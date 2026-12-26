"use server";

import { TaskPriority, TaskStatus } from "@prisma/client";
import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { createTaskAction } from "@/actions/production";
import {
  getTaskCalendarSnapshot,
  scheduleTaskCalendarCancellation,
  scheduleTaskCalendarSync,
  sendTaskCalendarInviteNow,
} from "@/lib/taskCalendarSync";
import { requireAuth } from "@/lib/auth";
import { getTaskTime, isValidTaskTime, taskDay } from "@/lib/taskTime";
import { createAuditLog } from "@/lib/audit";
import { canManageUnifiedCalendarTask } from "@/lib/unifiedCalendarAccess";
import { getTaskAssigneeIds, sameTaskAssignees, type TaskAssignment } from "@/lib/taskAssignees";
import { notifyAdditionalTaskAssignees, validateTaskAssignees } from "@/lib/taskAssigneesServer";

async function loadTaskAssignees(task: TaskAssignment) {
  const ids = getTaskAssigneeIds(task);
  if (!ids.length) return [];
  const users = await prisma.user.findMany({
    where: { id: { in: ids } },
    select: { id: true, name: true },
  });
  return ids.flatMap((id) => users.filter((u) => u.id === id));
}

async function getAccessibleTask(id: string) {
  const user = await requireAuth();
  const task = await prisma.projectTask.findUnique({
    where: { id },
    select: {
      id: true,
      title: true,
      description: true,
      status: true,
      priority: true,
      dueDate: true,
      dueTime: true,
      createdAt: true,
      assigneeId: true,
      additionalAssigneeIds: true,
      assignee: { select: { id: true, name: true } },
      domain: true,
      projectId: true,
      project: { select: { name: true } },
    },
  });
  if (!task) throw new Error("Tâche introuvable.");

  const allowed = await canManageUnifiedCalendarTask(user, task.domain);
  if (!allowed) {
    throw new Error("Vous n'êtes pas autorisé à modifier cette tâche.");
  }
  return { user, task };
}

export async function getCalendarTaskDetails(id: string) {
  try {
    const { task } = await getAccessibleTask(id);
    const users = await prisma.user.findMany({
      where: { isActive: true },
      select: { id: true, name: true, role: true },
      orderBy: { name: "asc" },
    });
    const assignees = await loadTaskAssignees(task);
    return {
      success: true as const,
      task: {
        id: task.id,
        title: task.title,
        description: task.description || "",
        status: task.status,
        priority: task.priority,
        dueDate: task.dueDate ? task.dueDate.toISOString() : null,
        dueTime: getTaskTime(task) || "",
        createdAt: task.createdAt.toISOString(),
        assigneeId: task.assigneeId || "",
        assigneeName: assignees.map((a) => a.name).join(", ") || null,
        assignees,
      },
      users,
    };
  } catch (error) {
    return {
      success: false as const,
      error: error instanceof Error ? error.message : "Impossible de charger la tâche.",
    };
  }
}

export async function updateCalendarTaskAction(
  id: string,
  data: {
    title?: string;
    description?: string;
    priority?: TaskPriority;
    assigneeId?: string;
    assigneeIds?: string[];
    dueDate?: string;
    dueTime?: string;
  }
) {
  try {
    const { user, task } = await getAccessibleTask(id);
    const update: {
      title?: string;
      description?: string | null;
      priority?: TaskPriority;
      assigneeId?: string | null;
      additionalAssigneeIds?: string[];
      dueDate?: Date;
      dueTime?: string | null;
    } = {};
    if (data.dueTime !== undefined) {
      if (data.dueTime !== "" && !isValidTaskTime(data.dueTime)) {
        return { success: false as const, error: "Choisissez une heure valide." };
      }
      update.dueTime = data.dueTime || null;
    } else if (data.dueDate !== undefined && !task.dueTime) {
      const previousTime = getTaskTime(task);
      if (previousTime) update.dueTime = previousTime;
    }

    if (data.title !== undefined) {
      if (!data.title.trim()) return { success: false as const, error: "Indiquez le titre de la tâche." };
      update.title = data.title.trim();
    }
    if (data.description !== undefined) update.description = data.description.trim() || null;
    if (data.priority !== undefined) {
      if (!Object.values(TaskPriority).includes(data.priority)) {
        return { success: false as const, error: "Priorité invalide." };
      }
      update.priority = data.priority;
    }
    if (data.dueDate !== undefined) {
      const parsed = new Date(`${data.dueDate}T00:00:00.000Z`);
      if (
        !/^\d{4}-\d{2}-\d{2}$/.test(data.dueDate) ||
        Number.isNaN(parsed.getTime()) ||
        parsed.toISOString().slice(0, 10) !== data.dueDate
      ) {
        return { success: false as const, error: "Choisissez une date valide." };
      }
      update.dueDate = parsed;
    }
    if (data.dueTime === "" && !update.dueDate && task.dueDate) {
      update.dueDate = new Date(`${taskDay(task.dueDate)}T00:00:00.000Z`);
    }
    const previousIds = getTaskAssigneeIds(task);
    if (data.assigneeIds !== undefined) {
      const assignment = await validateTaskAssignees(data.assigneeIds, task);
      if (!sameTaskAssignees(previousIds, getTaskAssigneeIds(assignment))) {
        Object.assign(update, assignment);
      }
    } else if (data.assigneeId !== undefined && data.assigneeId !== (task.assigneeId || "")) {
      if (data.assigneeId) {
        const assignee = await prisma.user.findFirst({
          where: { id: data.assigneeId, isActive: true },
          select: { id: true },
        });
        if (!assignee) {
          return { success: false as const, error: "Ce collaborateur est introuvable ou inactif." };
        }
      }
      update.assigneeId = data.assigneeId || null;
    }

    const calendarBefore = await getTaskCalendarSnapshot(id);
    const updated = await prisma.projectTask.update({
      where: { id },
      data: update,
      select: {
        id: true,
        title: true,
        description: true,
        status: true,
        priority: true,
        dueDate: true,
        dueTime: true,
        createdAt: true,
        assigneeId: true,
        additionalAssigneeIds: true,
        assignee: { select: { name: true } },
      },
    });

    if (calendarBefore) await scheduleTaskCalendarSync(id, "updated", calendarBefore);
    const updatedIds = getTaskAssigneeIds(updated);
    await notifyAdditionalTaskAssignees(
      updatedIds.filter((assignee) => !previousIds.includes(assignee)),
      { title: updated.title, projectId: task.projectId, project: task.project },
      user.id
    );
    const assignees = await loadTaskAssignees(updated);

    await createAuditLog({
      userId: user.id,
      action: "UPDATE_TASK",
      module: "PRODUCTION",
      entityId: id,
      details: {
        title: updated.title,
        projectId: task.projectId,
        previousDueDate: task.dueDate ? task.dueDate.toISOString() : null,
        dueDate: updated.dueDate ? updated.dueDate.toISOString() : null,
      },
    });

    for (const path of [
      "/rendez-vous",
      "/calendrier-technicien",
      "/calendrier-commercial",
      "/production",
      "/production-commerciale",
      "/projets",
      `/projets/${task.projectId}`,
      "/dashboard",
    ]) {
      revalidatePath(path);
    }

    return {
      success: true as const,
      task: {
        id: updated.id,
        title: updated.title,
        description: updated.description || "",
        status: updated.status as TaskStatus,
        priority: updated.priority,
        dueDate: updated.dueDate ? updated.dueDate.toISOString() : null,
        dueTime: getTaskTime(updated) || "",
        createdAt: updated.createdAt.toISOString(),
        assigneeId: updated.assigneeId || "",
        assigneeName: assignees.map((a) => a.name).join(", ") || null,
        assignees,
      },
    };
  } catch (error) {
    return {
      success: false as const,
      error: error instanceof Error ? error.message : "Impossible d'enregistrer la tâche.",
    };
  }
}

export async function deleteCalendarTaskAction(id: string) {
  try {
    const user = await requireAuth();
    const task = await prisma.projectTask.findUnique({
      where: { id },
      select: {
        id: true,
        title: true,
        domain: true,
        projectId: true,
        project: { select: { clientId: true } },
      },
    });
    if (!task) return { success: false as const, error: "Tâche introuvable." };

    const allowed = await canManageUnifiedCalendarTask(user, task.domain);
    if (!allowed) {
      return { success: false as const, error: "Vous n'êtes pas autorisé à supprimer cette tâche." };
    }

    const calendarBefore = await getTaskCalendarSnapshot(id);
    await prisma.projectTask.delete({ where: { id } });
    await scheduleTaskCalendarCancellation(calendarBefore);

    await createAuditLog({
      userId: user.id,
      action: "DELETE_TASK",
      module: "PRODUCTION",
      entityId: id,
      details: { title: task.title, projectId: task.projectId },
    });

    for (const path of [
      "/rendez-vous",
      "/calendrier-technicien",
      "/calendrier-commercial",
      "/production",
      "/production-commerciale",
      "/projets",
      `/projets/${task.projectId}`,
      "/abonnements",
      `/abonnements/${task.project.clientId}`,
      "/dashboard",
    ]) {
      revalidatePath(path);
    }

    return { success: true as const };
  } catch (error) {
    console.error("Error deleting calendar task:", error);
    return { success: false as const, error: "Impossible de supprimer la tâche." };
  }
}

export async function createUnifiedCalendarTaskAction(data: {
  clientId?: string;
  prospectId?: string;
  title: string;
  description?: string;
  dueDate: string;
  dueTime?: string;
  domain: "TECH" | "COMMERCIAL";
  priority?: TaskPriority;
  assigneeIds?: string[];
}) {
  try {
    const user = await requireAuth();
    if (data.domain !== "TECH" && data.domain !== "COMMERCIAL") {
      return { success: false as const, error: "Choisissez le type de tâche." };
    }
    if (!(await canManageUnifiedCalendarTask(user, data.domain))) {
      return { success: false as const, error: "Vous n'êtes pas autorisé à créer ce type de tâche." };
    }
    if (!data.title?.trim()) return { success: false as const, error: "Indiquez le titre de la tâche." };
    if (!data.clientId && !data.prospectId) {
      return { success: false as const, error: "Choisissez un client ou un prospect." };
    }
    if (data.clientId && data.prospectId) {
      return { success: false as const, error: "Choisissez un seul client ou prospect." };
    }
    const date = new Date(`${data.dueDate}T00:00:00.000Z`);
    if (
      !/^\d{4}-\d{2}-\d{2}$/.test(data.dueDate) ||
      Number.isNaN(date.getTime()) ||
      date.toISOString().slice(0, 10) !== data.dueDate
    ) {
      return { success: false as const, error: "Choisissez une date valide." };
    }

    const result = await createTaskAction({
      clientId: data.clientId,
      ...(data.prospectId ? { prospectId: data.prospectId } : {}),
      title: data.title.trim(),
      description: data.description,
      dueDate: data.dueDate,
      ...(data.dueTime ? { dueTime: data.dueTime } : {}),
      domain: data.domain,
      priority: data.priority,
      assigneeIds: data.assigneeIds || [],
    });
    return { success: true as const, id: result.task.id };
  } catch (error) {
    return {
      success: false as const,
      error: error instanceof Error ? error.message : "Impossible de créer la tâche.",
    };
  }
}

export async function sendCalendarTaskInviteAction(id: string) {
  try {
    const user = await requireAuth();
    const task = await prisma.projectTask.findUnique({ where: { id }, select: { dueDate: true, domain: true } });
    if (!task) return { success: false as const, error: "Tâche introuvable." };
    const allowed = await canManageUnifiedCalendarTask(user, task.domain);
    if (!allowed) {
      return { success: false as const, error: "Vous n'êtes pas autorisé à envoyer cette tâche à Google Agenda." };
    }
    if (!task.dueDate) {
      return { success: false as const, error: "Choisissez une date pour cette tâche." };
    }
    const sent = await sendTaskCalendarInviteNow(id);
    if (!sent) {
      return { success: false as const, error: "L'invitation Google Agenda n'a pas pu être envoyée." };
    }
    return { success: true as const };
  } catch (error) {
    return {
      success: false as const,
      error: error instanceof Error ? error.message : "Impossible d'envoyer l'invitation Google Agenda.",
    };
  }
}
