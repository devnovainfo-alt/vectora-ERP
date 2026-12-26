import { randomUUID } from "node:crypto";
import { prisma } from "@/lib/prisma";
import { queuePushNotifications } from "@/lib/webPush";
import { OFFER_DETAILS } from "@/lib/constants";
import { loadPackCatalog } from "@/lib/packs-server";
import { getWeeklyPublicationCollaborators } from "@/lib/directionAccess";
import { parseClientWeeklyAutomation } from "@/lib/utils";
import { getTaskAssigneeIds } from "@/lib/taskAssignees";
import { scheduleTaskCalendarSync } from "@/lib/taskCalendarSync";
import {
  getPublicationWeek,
  planClientPublications,
  type WeeklyPublication,
} from "@/lib/weeklyPublications";
import {
  loadSubscriptionChecklist,
  persistChecklistMatches,
} from "@/lib/subscriptionChecklistServer";

const COLLECTION = "WeeklyPublicationRuns";
const LOCK_MS = 5 * 60 * 1000;

type PlannedTask = WeeklyPublication & { assigneeId: string | null; projectId?: string };

async function command(data: Record<string, any>): Promise<any> {
  const result: any = await prisma.$runCommandRaw(data);
  if (result?.ok === 0 || result?.writeErrors?.length || result?.writeConcernError) {
    throw new Error("Impossible d'enregistrer la programmation hebdomadaire.");
  }
  return result;
}

async function findRuns(filter: Record<string, any>): Promise<any[]> {
  const rows: any[] = [];
  let result = await command({ find: COLLECTION, filter, batchSize: 1000 });
  rows.push(...(result?.cursor?.firstBatch || []));
  while (result?.cursor?.id && String(result.cursor.id?.$numberLong ?? result.cursor.id) !== "0") {
    result = await command({
      getMore: result.cursor.id,
      collection: COLLECTION,
    });
    rows.push(...(result.cursor?.nextBatch || []));
  }
  return rows;
}

async function saveRun(id: string, data: Record<string, any>) {
  await command({
    update: COLLECTION,
    updates: [{ q: { _id: id }, u: { $set: data }, upsert: true }],
  });
}

export async function scheduleWeeklyPublications(
  now: Date = new Date(),
  options: { clientIds?: string[] } = {}
) {
  const week = getPublicationWeek(now);
  const summary = {
    success: true,
    week: week.key,
    clientsProcessed: 0,
    publicationsCreated: 0,
    errors: 0,
    busy: false,
  };
  if (week.weekIndex > 3) return summary;

  const owner = randomUUID();
  try {
    await command({
      update: COLLECTION,
      updates: [
        {
          q: { _id: "lock", expiresAt: { $lte: Date.now() } },
          u: { $set: { owner, expiresAt: Date.now() + LOCK_MS } },
          upsert: true,
        },
      ],
    });
  } catch (error) {
    const lock = await findRuns({ _id: "lock" });
    if (lock[0] && lock[0].owner !== owner && Number(lock[0].expiresAt) > Date.now()) {
      return { ...summary, busy: true };
    }
    throw error;
  }

  const createdIds: string[] = [];
  const counts = new Map<string, number>();

  try {
    await loadPackCatalog();
    const collaborators = await getWeeklyPublicationCollaborators();
    const eligible = new Map(collaborators.map((u) => [u.id, u]));
    const clients = await prisma.client.findMany({
      where: {
        status: "ACTIVE",
        ...(options.clientIds ? { id: { in: options.clientIds } } : {}),
      },
      orderBy: { createdAt: "asc" },
      select: {
        id: true,
        companyName: true,
        offerType: true,
        notes: true,
        contractStart: true,
        assignedToId: true,
        projects: {
          where: { status: { notIn: ["COMPLETED", "CANCELLED"] } },
          orderBy: { createdAt: "asc" },
          select: { id: true, name: true, managerId: true },
        },
      },
    });

    const runs = await findRuns({ week: week.key });
    const runById = new Map(runs.map((r) => [String(r._id), r]));
    const load = new Map(collaborators.map((u) => [u.id, 0]));
    const lastTask = await prisma.projectTask.findFirst({
      where: { status: "TODO" },
      orderBy: { orderIndex: "desc" },
      select: { orderIndex: true },
    });
    let orderIndex = lastTask?.orderIndex ?? 0;

    for (const client of clients) {
      const runId = `${week.key}:${client.id}`;
      try {
        const previous = runById.get(runId);
        if (previous?.status === "done") continue;
        if (parseClientWeeklyAutomation(client.notes).sundayPublicationsDisabled) continue;

        await command({
          update: COLLECTION,
          updates: [{ q: { _id: "lock", owner }, u: { $set: { expiresAt: Date.now() + LOCK_MS } } }],
        });

        let planned: PlannedTask[];
        let projectId: string | undefined = previous?.projectId || undefined;

        if (previous?.plan) {
          planned = JSON.parse(previous.plan);
        } else {
          const checklist = await loadSubscriptionChecklist(client.id, week.key.slice(0, 7));
          const weekSlots = checklist.data.items.filter(
            (item) => item.category === "publication" && item.weekIndex === week.weekIndex
          );
          // Use the monthly checklist so tasks created or moved from the client record
          // are not duplicated by the Sunday scheduler.
          const existing = weekSlots.flatMap((item) => {
            if (!item.task) return [];
            const title =
              item.format === "REEL_9_16" ? "Reel" :
              item.format === "CAROUSEL" ? "Carrousel" : "Maquette";
            return [{ title }];
          });
          await persistChecklistMatches(client.id, checklist.data.items);
          const publications = planClientPublications(
            client,
            OFFER_DETAILS[client.offerType]?.name || client.offerType,
            now,
            existing
          );

          const recent = publications.length
            ? await prisma.projectTask.findMany({
                where: {
                  project: { clientId: client.id },
                  domain: { not: "COMMERCIAL" },
                },
                orderBy: { createdAt: "desc" },
                take: 20,
                select: { title: true, assigneeId: true, additionalAssigneeIds: true },
              })
            : [];

          const project =
            client.projects.find((p) => /^Abonnement/i.test(p.name)) || client.projects[0];
          projectId = project?.id;

          planned = publications.map((publication) => {
            const preferredRole = publication.format === "REEL_9_16" ? "VIDEO_EDITOR" : "DESIGNER";
            const specialists = collaborators.filter((u) => u.role === preferredRole);
            let assigneeId: string | null = null;

            const previousPublication = recent.find(
              (t) =>
                !/recouvrement|règlement|renouvellement|contact/i.test(t.title) &&
                getTaskAssigneeIds(t).some((id) => eligible.has(id)) &&
                (publication.format === "REEL_9_16"
                  ? /reel/i.test(t.title)
                  : /maquette|publication|post|carrousel/i.test(t.title))
            );
            const previousAssignee = previousPublication
              ? getTaskAssigneeIds(previousPublication).find((id) => eligible.has(id))
              : undefined;

            if (project?.managerId && eligible.has(project.managerId)) {
              assigneeId = project.managerId;
            } else if (previousAssignee) {
              assigneeId = previousAssignee;
            } else {
              const candidates = specialists.length ? specialists : collaborators;
              const sorted = [...candidates].sort((a, b) => (load.get(a.id) || 0) - (load.get(b.id) || 0));
              assigneeId = sorted[0]?.id || null;
            }
            if (assigneeId) load.set(assigneeId, (load.get(assigneeId) || 0) + 1);
            return { ...publication, assigneeId };
          });

          if (planned.length && !projectId) {
            const createdProject = await prisma.project.create({
              data: {
                clientId: client.id,
                name: `Abonnement — ${client.companyName}`,
                code: `PRJ-${randomUUID()}`,
                description: "Projet créé automatiquement pour les publications hebdomadaires.",
                status: "IN_PRODUCTION",
              },
            });
            projectId = createdProject.id;
          }

          await saveRun(runId, {
            week: week.key,
            clientId: client.id,
            status: "pending",
            projectId: projectId || null,
            plan: JSON.stringify(planned),
          });
        }

        for (const item of planned) {
          if (!projectId) throw new Error("Projet de publication introuvable.");
          const exists = await prisma.projectTask.findUnique({ where: { id: item.id }, select: { id: true } });
          if (exists) continue;

          // Recheck permissions when resuming a partially completed run.
          const assigneeId =
            item.assigneeId && eligible.has(item.assigneeId)
              ? item.assigneeId
              : collaborators[0]?.id || null;
          await prisma.projectTask.create({
            data: {
              id: item.id,
              projectId,
              assigneeId,
              title: item.title,
              description: item.description,
              status: "TODO",
              priority: "MEDIUM",
              domain: "TECH",
              dueDate: new Date(item.dueDate),
              orderIndex: ++orderIndex,
            },
          });
          createdIds.push(item.id);
          if (assigneeId) counts.set(assigneeId, (counts.get(assigneeId) || 0) + 1);
        }

        if (planned.length) {
          const checklist = await loadSubscriptionChecklist(client.id, week.key.slice(0, 7));
          await persistChecklistMatches(client.id, checklist.data.items);
        }
        await saveRun(runId, { week: week.key, clientId: client.id, status: "done" });
        summary.clientsProcessed++;
      } catch (error) {
        summary.errors++;
        console.error("Erreur de programmation des publications du client", client.id, error);
      }
    }
  } finally {
    try {
      if (counts.size) {
        const publicationNotifications = [...counts.entries()].map(([userId, count]) => ({
          userId,
          title: "📅 Publications de la semaine programmées",
          message: `${count} publication(s) client ont été programmées pour la semaine du ${week.key.split("-").reverse().join("/")}.`,
          type: "TASK",
          link: "/rendez-vous",
        }));
        await prisma.notification.createMany({ data: publicationNotifications });
        await queuePushNotifications(publicationNotifications);
      }
    } catch (error) {
      console.error("Erreur de notification des publications hebdomadaires :", error);
    }
    try {
      await scheduleTaskCalendarSync(createdIds);
    } catch (error) {
      console.error("Erreur de synchronisation des publications hebdomadaires :", error);
    }
    await command({
      delete: COLLECTION,
      deletes: [{ q: { _id: "lock", owner }, limit: 1 }],
    }).catch((error) => console.error("Erreur de libération de la programmation :", error));
  }

  summary.publicationsCreated = createdIds.length;
  summary.success = summary.errors === 0;
  return summary;
}

const catchUpCache = globalThis as typeof globalThis & {
  __weeklyPublicationCatchUp?: { week: string; until: number };
};

/** Reprend la programmation si le cron de dimanche n'a pas pu s'exécuter. */
export async function catchUpWeeklyPublications() {
  if (process.env.NODE_ENV !== "production" || process.env.VERCEL_ENV !== "production") return;
  const now = new Date();
  const week = getPublicationWeek(now);
  // Sunday morning before the scheduled 07:00 run, and the Friday/Saturday weekend.
  const localHour = new Date(now.getTime() + 3600000).getUTCHours();
  if (week.dayIndex >= 5 || (week.dayIndex === 0 && localHour < 8) || week.weekIndex > 3) return;

  const cached = catchUpCache.__weeklyPublicationCatchUp;
  if (cached?.week === week.key && cached.until > Date.now()) return;
  catchUpCache.__weeklyPublicationCatchUp = { week: week.key, until: Date.now() + 10 * 60 * 1000 };

  try {
    await scheduleWeeklyPublications(now);
  } catch (error) {
    console.error("Erreur de reprise des publications hebdomadaires :", error);
  }
}
