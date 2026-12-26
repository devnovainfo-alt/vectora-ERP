"use server";

import { prisma } from "@/lib/prisma";
import { revalidatePath } from "next/cache";
import {
  parseClientWeeklyAutomation,
  WEEKLY_AUTOMATION_DAYS,
} from "@/lib/utils";
import { getWeekEnd, getWeekStart } from "@/lib/taskRules";
import { isClientNotInterested } from "@/lib/close-not-interested-followups";
import { requireAuth } from "@/lib/auth";
import { userCanOpenDirectionPage } from "@/lib/directionAccess";
import { scheduleWeeklyPublications } from "@/lib/weeklyPublicationsServer";

const DAY_TO_JS: Record<string, number> = {
  DIMANCHE: 0,
  LUNDI: 1,
  MARDI: 2,
  MERCREDI: 3,
  JEUDI: 4,
  VENDREDI: 5,
  SAMEDI: 6,
};

function refresh() {
  revalidatePath("/clients");
  revalidatePath("/relances");
  revalidatePath("/production");
  revalidatePath("/rendez-vous");
  revalidatePath("/abonnements");
}

/** Déclenchement manuel depuis la fiche client, limité à ce client. */
export async function scheduleClientPublicationsAction(clientId: string) {
  const user = await requireAuth();
  const [production, calendar, clients] = await Promise.all([
    userCanOpenDirectionPage(user, "PRODUCTION"),
    userCanOpenDirectionPage(user, "CALENDRIER_TACHES"),
    userCanOpenDirectionPage(user, "CLIENTS"),
  ]);
  if (!(production && (calendar || clients))) {
    throw new Error("Vous n'êtes pas autorisé à programmer les publications.");
  }
  const result = await scheduleWeeklyPublications(new Date(), { clientIds: [clientId] });
  refresh();
  return result;
}

/**
 * Déclenche les contacts hebdomadaires activés sur les fiches clients.
 * Les publications sont programmées chaque dimanche par /api/cron/sunday-publications.
 */
export async function dispatchWeeklyClientAutomationAction() {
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
      assignedToId: true,
      notes: true,
    },
  });

  let contactsCreated = 0;
  let clientsProcessed = 0;

  for (const client of clients) {
    const config = parseClientWeeklyAutomation(client.notes);
    if (!config.contactEnabled) continue;

    if (config.day && WEEKLY_AUTOMATION_DAYS.includes(config.day as any)) {
      if (DAY_TO_JS[config.day] !== now.getDay()) continue;
    } else if (now.getDay() !== 1) {
      continue;
    }

    clientsProcessed += 1;

    if (!(await isClientNotInterested(client.id))) {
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

  refresh();

  return {
    success: true,
    weekKey,
    clientsProcessed,
    publicationsCreated: 0,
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
