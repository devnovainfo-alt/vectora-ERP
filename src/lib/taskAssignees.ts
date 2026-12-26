export type TaskAssignment = {
  assigneeId?: string | null;
  additionalAssigneeIds?: string[] | null;
};

export function getTaskAssigneeIds(task: TaskAssignment): string[] {
  return Array.from(
    new Set(
      [task.assigneeId, ...(task.additionalAssigneeIds || [])].filter(
        (id): id is string => Boolean(id)
      )
    )
  );
}

export function taskAssignedTo(userId: string) {
  return {
    OR: [{ assigneeId: userId }, { additionalAssigneeIds: { has: userId } }],
  };
}

export function splitTaskAssignees(ids: string[], previousPrimary?: string | null) {
  const unique = Array.from(new Set(ids.filter(Boolean)));
  const primary =
    previousPrimary && unique.includes(previousPrimary) ? previousPrimary : unique[0] || null;
  return {
    assigneeId: primary,
    additionalAssigneeIds: unique.filter((id) => id !== primary),
  };
}

export function sameTaskAssignees(a: string[], b: string[]) {
  return a.length === b.length && a.every((id) => b.includes(id));
}

export function getTaskAssigneeNames(
  task: TaskAssignment & { assignee?: { name: string } | null },
  users: { id: string; name: string }[]
): string[] {
  const names: string[] = [];
  if (task.assignee) names.push(task.assignee.name);
  for (const id of task.additionalAssigneeIds || []) {
    if (id === task.assigneeId) continue;
    const user = users.find((u) => u.id === id);
    if (user) names.push(user.name);
  }
  return names;
}
