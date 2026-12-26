import { prisma } from "@/lib/prisma";
import { getTaskAssigneeIds, splitTaskAssignees, type TaskAssignment } from "@/lib/taskAssignees";
import { createNotificationWithEmail } from "@/actions/notifications";

export async function validateTaskAssignees(ids: string[], previous: TaskAssignment = {}) {
  if (!Array.isArray(ids) || ids.some((id) => typeof id !== "string" || !id)) {
    throw new Error("Liste de collaborateurs invalide.");
  }
  const unique = Array.from(new Set(ids));
  const existing = getTaskAssigneeIds(previous);
  const added = unique.filter((id) => !existing.includes(id));
  if (added.length > 0) {
    const count = await prisma.user.count({
      where: { id: { in: added }, isActive: true },
    });
    if (count !== added.length) {
      throw new Error("Un collaborateur sélectionné est introuvable ou inactif.");
    }
  }
  return splitTaskAssignees(unique, previous.assigneeId);
}

export async function notifyAdditionalTaskAssignees(
  ids: string[],
  task: { title: string; projectId: string; project: { name: string } },
  actorId?: string
) {
  await Promise.all(
    ids
      .filter((id) => id !== actorId)
      .map((userId) =>
        createNotificationWithEmail({
          userId,
          title: "📌 Tâche assignée",
          message: `La tâche "${task.title}" vous a été assignée sur le projet ${task.project.name}.`,
          type: "TASK",
          link: `/projets/${task.projectId}`,
        }).catch(() => {})
      )
  );
}
