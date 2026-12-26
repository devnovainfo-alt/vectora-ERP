"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { requireAuth } from "@/lib/auth";
import { userCanOpenDirectionPage } from "@/lib/directionAccess";
import { createAuditLog } from "@/lib/audit";
import { getTaskCalendarSnapshot, scheduleTaskCalendarSync } from "@/lib/taskCalendarSync";
import {
  createChecklistTasks,
  loadSubscriptionChecklist,
  persistChecklistMatches,
  withChecklistLock,
} from "@/lib/subscriptionChecklistServer";
import { isChecklistTaskDone, type SubscriptionChecklist } from "@/lib/subscriptionChecklist";

type Result =
  | { success: true; data: SubscriptionChecklist; created?: number }
  | { success: false; error: string };

async function authorize(edit: boolean) {
  const user = await requireAuth();
  const access = await prisma.directionAccessConfig.findUnique({
    where: { profileId: user.id },
    select: { id: true },
  });
  if (user.role !== "ADMIN" && user.role !== "SALES_DIRECTOR" && !access) {
    throw new Error("Vous n'êtes pas autorisé à accéder à cette fiche client.");
  }
  const [clients, production, calendar] = await Promise.all([
    userCanOpenDirectionPage(user, "CLIENTS"),
    userCanOpenDirectionPage(user, "PRODUCTION"),
    userCanOpenDirectionPage(user, "CALENDRIER_TACHES"),
  ]);
  if (!clients) throw new Error("Vous n'êtes pas autorisé à accéder à cette fiche client.");
  const canEdit = production || calendar;
  if (edit && !canEdit) {
    throw new Error("Vous n'êtes pas autorisé à modifier les tâches de production.");
  }
  return { user, canEdit };
}

function failure(error: unknown): Result {
  console.error("Erreur checklist abonnement :", error);
  return {
    success: false,
    error: error instanceof Error && !error.name.startsWith("Prisma")
      ? error.message
      : "Impossible de synchroniser la checklist.",
  };
}

function refresh(clientId: string) {
  revalidatePath(`/clients/${clientId}`);
  revalidatePath(`/abonnements/${clientId}`);
  revalidatePath("/production");
  revalidatePath("/rendez-vous");
  revalidatePath("/calendrier-technicien");
  revalidatePath("/dashboard");
}

export async function getSubscriptionChecklistAction(clientId: string, month: string): Promise<Result> {
  try {
    const { canEdit } = await authorize(false);
    const { data } = await loadSubscriptionChecklist(clientId, month);
    return { success: true, data: { ...data, canEdit } };
  } catch (error) {
    return failure(error);
  }
}

export async function syncSubscriptionChecklistAction(clientId: string, month: string): Promise<Result> {
  try {
    const { user, canEdit } = await authorize(true);
    const result = await withChecklistLock(async () => {
      const state = await loadSubscriptionChecklist(clientId, month);
      await persistChecklistMatches(clientId, state.data.items);
      const missing = state.data.items.filter((item) => !item.task);
      const created = await createChecklistTasks(state, missing.map((item) => ({ item })));
      await scheduleTaskCalendarSync(created);
      const updated = await loadSubscriptionChecklist(clientId, month);
      return { data: { ...updated.data, canEdit }, created: created.length };
    });

    await createAuditLog({
      userId: user.id,
      action: "SYNC_SUBSCRIPTION_CHECKLIST",
      module: "PRODUCTION",
      entityId: clientId,
      details: { month, created: result.created },
    });
    refresh(clientId);
    return { success: true, ...result };
  } catch (error) {
    return failure(error);
  }
}

export async function updateSubscriptionChecklistAction(
  clientId: string,
  month: string,
  target: { key?: string; taskId?: string },
  change: { completed?: boolean; dueDate?: string; schedule?: boolean }
): Promise<Result> {
  try {
    const { user, canEdit } = await authorize(true);
    if (!target || !change || typeof change !== "object") throw new Error("Modification invalide.");
    if (change.completed !== undefined && typeof change.completed !== "boolean") {
      throw new Error("Statut invalide.");
    }
    if (change.dueDate !== undefined) {
      const date = new Date(`${change.dueDate}T00:00:00.000Z`);
      if (
        typeof change.dueDate !== "string" ||
        !/^\d{4}-\d{2}-\d{2}$/.test(change.dueDate) ||
        Number.isNaN(date.getTime()) ||
        date.toISOString().slice(0, 10) !== change.dueDate
      ) {
        throw new Error("Date invalide.");
      }
    }

    const data = await withChecklistLock(async () => {
      const state = await loadSubscriptionChecklist(clientId, month);
      const item = target.key ? state.data.items.find((i) => i.key === target.key) : undefined;
      const other = !target.key && target.taskId
        ? state.data.otherTasks.find((t) => t.id === target.taskId)
        : undefined;
      if (!item && !other) {
        throw new Error("Cet élément de l'abonnement a changé. Actualisez la checklist.");
      }

      await persistChecklistMatches(clientId, state.data.items);
      const task = item?.task || other;
      let taskId: string;

      if (task) {
        taskId = task.id;
        const update: { status?: "TODO" | "COMPLETED"; dueDate?: Date } = {};
        if (change.completed !== undefined && change.completed !== isChecklistTaskDone(task)) {
          update.status = change.completed ? "COMPLETED" : "TODO";
        }
        if (change.dueDate !== undefined) {
          update.dueDate = new Date(`${change.dueDate}T00:00:00.000Z`);
        }
        const before = change.dueDate !== undefined ? await getTaskCalendarSnapshot(task.id) : null;
        if (Object.keys(update).length) {
          await prisma.projectTask.update({ where: { id: task.id }, data: update });
        }
        if (before) await scheduleTaskCalendarSync(task.id, "updated", before);
      } else if (item) {
        const created = await createChecklistTasks(state, [{
          item,
          completed: change.completed === true,
          dueDate: change.dueDate,
        }]);
        taskId = created[0];
        if (change.completed !== true) await scheduleTaskCalendarSync(created);
      } else {
        throw new Error("Tâche introuvable.");
      }

      await createAuditLog({
        userId: user.id,
        action: "UPDATE_SUBSCRIPTION_CHECKLIST",
        module: "PRODUCTION",
        entityId: taskId,
        details: { clientId, month, ...change },
      });

      const updated = await loadSubscriptionChecklist(clientId, month);
      return { ...updated.data, canEdit };
    });

    refresh(clientId);
    return { success: true, data };
  } catch (error) {
    return failure(error);
  }
}
