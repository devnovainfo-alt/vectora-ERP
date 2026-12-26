"use server";

import { prisma } from "@/lib/prisma";
import { scheduleTaskCalendarSync } from "@/lib/taskCalendarSync";
import { TaskPriority } from "@prisma/client";
import { revalidatePath } from "next/cache";
import {
  parseClientWeeklyAutomation,
  WEEKLY_AUTOMATION_DAYS,
} from "@/lib/utils";
import { WEEKLY_QUOTAS_BY_OFFER } from "@/lib/aiContentGenerator";
import { loadPackCatalog } from "@/lib/packs-server";
import { TASK_DELAY_DAYS } from "@/lib/constants";
import { getWeekEnd, getWeekStart } from "@/lib/taskRules";
import { createNotificationWithEmail } from "@/actions/notifications";
import { isClientNotInterested } from "@/lib/close-not-interested-followups";

const DAY_TO_JS: Record<string, number> = {
  DIMANCHE: 0,
  LUNDI: 1,
  MARDI: 2,
  MERCREDI: 3,
  JEUDI: 4,
  VENDREDI: 5,
  SAMEDI: 6,
};

/**
 * Déclenche les programmations hebdomadaires activées sur les fiches clients.
 * Appelé par le cron /api/cron/weekly-content et par le bouton manuel.
 */
export async function dispatchWeeklyClientAutomationAction() {
  await loadPackCatalog();
  const now = new Date();
  const weekStart = getWeekStart(now);
  const weekEnd = getWeekEnd(now);
  const weekKey = `S${String(getWeekNumber(now)).padStart(2, "0")}-${now.getFullYear()}`;

  const clients = await prisma.client.findMany({
    where: {
      status: { in: ["ACTIVE", "IN_PREPARATION"] },
      notes: { contains: "CLIENT_WEEKLY_AUTOMATION" },
    },
    select: {
      id: true,
      companyName: true,
      offerType: true,
      assignedToId: true,
      notes: true,
    },
  });

  let publicationsCreated = 0;
  let contactsCreated = 0;
  let clientsProcessed = 0;

  for (const client of clients) {
    const config = parseClientWeeklyAutomation(client.notes);
    if (!config.publicationsEnabled && !config.contactEnabled) continue;

    if (config.day && WEEKLY_AUTOMATION_DAYS.includes(config.day as any)) {
      if (DAY_TO_JS[config.day] !== now.getDay()) continue;
    } else if (now.getDay() !== 1) {
      // Par défaut : début de semaine (lundi) si aucun jour n'est précisé.
      continue;
    }

    clientsProcessed += 1;

    // 1) Publications hebdomadaires -> vraies tâches de production
    if (config.publicationsEnabled) {
      const quota = WEEKLY_QUOTAS_BY_OFFER[client.offerType as keyof typeof WEEKLY_QUOTAS_BY_OFFER]?.weekly || 1;

      let project = await prisma.project.findFirst({
        where: { clientId: client.id, status: { notIn: ["COMPLETED", "CANCELLED"] } },
        orderBy: { createdAt: "desc" },
      });
      if (!project) {
        const count = await prisma.project.count();
        project = await prisma.project.create({
          data: {
            clientId: client.id,
            name: `Régie & Tâches — ${client.companyName}`,
            code: `PRJ-${now.getFullYear()}-${String(count + 1).padStart(3, "0")}`,
            description: "Projet créé automatiquement pour les publications hebdomadaires.",
            status: "IN_PRODUCTION",
          },
        });
      }

      const existing = await prisma.projectTask.count({
        where: {
          projectId: project.id,
          title: { contains: weekKey },
          createdAt: { gte: weekStart, lte: weekEnd },
        },
      });

      const lastTask = await prisma.projectTask.findFirst({
        where: { status: "TODO" },
        orderBy: { orderIndex: "desc" },
        select: { orderIndex: true },
      });
      let orderIndex = lastTask?.orderIndex ?? 0;

      for (let i = existing; i < quota; i += 1) {
        orderIndex += 1;
        const task = await prisma.projectTask.create({
          data: {
            projectId: project.id,
            title: `Publication hebdomadaire ${weekKey} — ${client.companyName} (${i + 1}/${quota})`,
            description: "Génération et production automatiques du contenu de la semaine (plan éditorial Vectora Digital).",
            status: "TODO",
            priority: TaskPriority.MEDIUM,
            dueDate: new Date(now.getTime() + TASK_DELAY_DAYS * 86400000),
            orderIndex,
          },
          include: { project: { include: { client: true } } },
        });

        publicationsCreated += 1;
        await scheduleTaskCalendarSync(task.id);

        const recipients = await prisma.user.findMany({
          where: {
            isActive: true,
            role: { in: ["ADMIN", "SALES_DIRECTOR", "TECH_LEAD", "DESIGNER", "VIDEO_EDITOR", "DEVELOPER"] },
          },
          select: { id: true },
        });
        for (const recipient of recipients) {
          await createNotificationWithEmail({
            userId: recipient.id,
            title: "📅 Publication hebdomadaire programmée",
            message: `Une publication automatique a été créée pour ${client.companyName} (${weekKey}).`,
            type: "TASK",
            link: `/rendez-vous`,
          }).catch(() => {});
        }
      }
    }

    // 2) Contact hebdomadaire du client -> relance planifiée
    if (config.contactEnabled && !(await isClientNotInterested(client.id))) {
      const existingContact = await prisma.followUp.count({
        where: {
          clientId: client.id,
          sourceType: "CLIENT_WEEKLY_CONTACT",
          scheduledAt: { gte: weekStart, lte: weekEnd },
        },
      });

      if (existingContact === 0) {
        const responsible =
          (client.assignedToId
            ? await prisma.user.findUnique({ where: { id: client.assignedToId }, select: { id: true } })
            : null) ||
          (await prisma.user.findFirst({
            where: { isActive: true, role: { in: ["SALES_REP", "SALES_DIRECTOR", "ADMIN"] } },
            select: { id: true },
          }));

        if (responsible) {
          const scheduledAt = new Date(now);
          scheduledAt.setDate(scheduledAt.getDate() + 1);
          scheduledAt.setHours(9, 0, 0, 0);

          await prisma.followUp.create({
            data: {
              clientId: client.id,
              userId: responsible.id,
              stepNumber: 1,
              sourceType: "CLIENT_WEEKLY_CONTACT",
              delayLabel: "Hebdomadaire",
              scheduledAt,
              status: "SCHEDULED",
              notes: `Contact automatique de début de semaine — ${weekKey}`,
            },
          });
          contactsCreated += 1;
        }
      }
    }
  }

  revalidatePath("/clients");
  revalidatePath("/relances");
  revalidatePath("/production");
  revalidatePath("/rendez-vous");

  return {
    success: true,
    weekKey,
    clientsProcessed,
    publicationsCreated,
    contactsCreated,
  };
}

function getWeekNumber(date: Date): number {
  const target = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));
  const dayNum = target.getUTCDay() || 7;
  target.setUTCDate(target.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(target.getUTCFullYear(), 0, 1));
  return Math.ceil((((target.getTime() - yearStart.getTime()) / 86400000) + 1) / 7);
}
