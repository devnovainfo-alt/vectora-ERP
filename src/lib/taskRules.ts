import { TASK_DELAY_DAYS } from "@/lib/constants";

export interface TaskScheduleLike {
  dueDate?: Date | string | null;
  createdAt: Date | string;
  status?: string;
}

const DAY_MS = 24 * 60 * 60 * 1000;

/** Échéance effective : date d'échéance explicite, sinon createdAt + 3 jours. */
export function getTaskEffectiveDueDate(task: TaskScheduleLike): Date {
  if (task.dueDate) {
    const date = new Date(task.dueDate);
    if (!Number.isNaN(date.getTime())) return date;
  }
  return new Date(new Date(task.createdAt).getTime() + TASK_DELAY_DAYS * DAY_MS);
}

/** Une tâche est en retard dès que son échéance est dépassée (délai standard : 3 jours). */
export function isTaskLate(task: TaskScheduleLike, now: number = Date.now()): boolean {
  if (task.status === "COMPLETED" || task.status === "VALIDATED") return false;
  return getTaskEffectiveDueDate(task).getTime() < now;
}

/** Début de la semaine (lundi 00:00) dans le fuseau local. */
export function getWeekStart(now: Date = new Date()): Date {
  const start = new Date(now);
  start.setHours(0, 0, 0, 0);
  const day = start.getDay();
  const diff = day === 0 ? -6 : 1 - day;
  start.setDate(start.getDate() + diff);
  return start;
}

/** Fin de la semaine (dimanche 23:59:59) dans le fuseau local. */
export function getWeekEnd(now: Date = new Date()): Date {
  const end = getWeekStart(now);
  end.setDate(end.getDate() + 6);
  end.setHours(23, 59, 59, 999);
  return end;
}

/** Vrai si l'échéance effective tombe dans la semaine en cours. */
export function isTaskThisWeek(task: TaskScheduleLike, now: Date = new Date()): boolean {
  const time = getTaskEffectiveDueDate(task).getTime();
  return time >= getWeekStart(now).getTime() && time <= getWeekEnd(now).getTime();
}

/** Tri : tâches en retard en premier, puis par date d'échéance croissante. */
export function sortTasksBySchedule<T extends TaskScheduleLike>(tasks: T[], now: number = Date.now()): T[] {
  return [...tasks].sort((a, b) => {
    const aLate = isTaskLate(a, now) ? 1 : 0;
    const bLate = isTaskLate(b, now) ? 1 : 0;
    if (aLate !== bLate) return bLate - aLate;
    return getTaskEffectiveDueDate(a).getTime() - getTaskEffectiveDueDate(b).getTime();
  });
}

export function toDateInputValue(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function defaultTaskDueDate(now: Date = new Date()): string {
  return toDateInputValue(new Date(now.getTime() + TASK_DELAY_DAYS * DAY_MS));
}
