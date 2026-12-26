export const DEFAULT_TASK_TIME = "09:00";

export function isValidTaskTime(value: unknown): value is string {
  return typeof value === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(value);
}

export function taskDay(date: Date): string {
  return new Date(date.getTime() + 60 * 60 * 1000).toISOString().slice(0, 10);
}

export function getTaskTime(task: { dueDate: Date | string | null; dueTime?: string | null }): string | null {
  if (isValidTaskTime(task.dueTime)) return task.dueTime;
  if (!task.dueDate) return null;
  const date = new Date(task.dueDate);
  if (date.toISOString().slice(11) === "00:00:00.000Z") return null;
  return new Date(date.getTime() + 60 * 60 * 1000).toISOString().slice(11, 16);
}

export function getTaskStart(task: { dueDate: Date | string | null; dueTime?: string | null }): Date | null {
  if (!task.dueDate) return null;
  const date = new Date(task.dueDate);
  const time = getTaskTime(task) || DEFAULT_TASK_TIME;
  return new Date(`${taskDay(date)}T${time}:00+01:00`);
}
