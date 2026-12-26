import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { algiersDate } from "@/lib/desktopCalendar";
import { getUnifiedCalendarAccess } from "@/lib/unifiedCalendarAccess";
import { taskAssignedTo } from "@/lib/taskAssignees";
import { getLatestRemarkText } from "@/lib/remarks";
import { getTaskTime } from "@/lib/taskTime";

export type TodayUser = { id: string; name: string; email: string; role: string };

const DAY = 24 * 60 * 60 * 1000;

export function todayRange() {
  const today = algiersDate(new Date());
  const start = new Date(`${today}T00:00:00+01:00`);
  const end = new Date(start.getTime() + DAY);
  return { today, start, end };
}

export async function todayTaskWhere(user: TodayUser, scope: "mine" | "all", allowUndo = false) {
  if (user.role !== "ADMIN") {
    await prisma.directionAccessConfig.findUnique({
      where: { profileId: user.id },
      select: { profileId: true },
    });
  }
  const access = await getUnifiedCalendarAccess(user);
  const allowed = access.technical || access.commercial;
  const { today, start, end } = todayRange();
  const range = { gte: start, lt: end };

  const domain: Prisma.ProjectTaskWhereInput =
    access.technical && access.commercial
      ? {}
      : access.commercial
        ? { domain: "COMMERCIAL" }
        : { domain: { not: "COMMERCIAL" } };

  const where: Prisma.ProjectTaskWhereInput = {
    AND: [
      domain,
      scope === "all" ? {} : taskAssignedTo(user.id),
      {
        project: {
          OR: [
            { client: { status: { in: ["ACTIVE", "IN_PREPARATION"] } } },
            { code: { startsWith: "PROSPECT-" } },
            {
              status: {
                in: ["IN_PRODUCTION", "PLANNING", "NEW_REQUEST", "CLIENT_VALIDATION", "REVISION"],
              },
            },
          ],
        },
      },
      {
        OR: [
          { dueDate: range },
          { dueDate: { lt: start }, status: { in: ["TODO", "IN_PROGRESS"] } },
          { dueDate: null, createdAt: range },
          ...(allowUndo
            ? [{
                dueDate: { lt: start },
                status: "COMPLETED" as const,
                updatedAt: { gte: new Date(Date.now() - DAY) },
              }]
            : []),
        ],
      },
    ],
  };
  return { allowed, where, today };
}

export function canChangeTodayTask(
  user: TodayUser,
  task: { assigneeId: string | null; additionalAssigneeIds: string[]; status: string }
) {
  if (task.status === "VALIDATED") return false;
  return (
    user.role === "ADMIN" ||
    user.role === "SALES_DIRECTOR" ||
    task.assigneeId === user.id ||
    (task.additionalAssigneeIds || []).includes(user.id)
  );
}

const priorityLabels: Record<string, string> = {
  URGENT: "Urgente",
  HIGH: "Haute",
  MEDIUM: "Moyenne",
  LOW: "Basse",
};
const priorityOrder: Record<string, number> = { URGENT: 0, HIGH: 1, MEDIUM: 2, LOW: 3 };
const statusLabels: Record<string, string> = {
  TODO: "À faire",
  IN_PROGRESS: "En cours",
  COMPLETED: "Terminée",
  VALIDATED: "Validée",
};

export async function loadTodayTasks(user: TodayUser, scope: "mine" | "all") {
  const { allowed, where, today } = await todayTaskWhere(user, scope);
  const { start, end } = todayRange();
  const select = {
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
    project: { select: { name: true, client: { select: { companyName: true } } } },
  } satisfies Prisma.ProjectTaskSelect;

  const [current, overdue] = allowed
    ? await Promise.all([
        prisma.projectTask.findMany({
          where: {
            AND: [
              where,
              {
                OR: [
                  { dueDate: { gte: start, lt: end } },
                  { dueDate: null, createdAt: { gte: start, lt: end } },
                ],
              },
            ],
          },
          select,
          orderBy: { createdAt: "desc" },
          take: 1001,
        }),
        prisma.projectTask.findMany({
          where: { AND: [where, { dueDate: { lt: start } }] },
          select,
          orderBy: { dueDate: "desc" },
          take: 1001,
        }),
      ])
    : [[], []];

  const tasks = [...current, ...overdue];
  let truncated = false;
  let bytes = 0;
  const items = [];
  for (const task of tasks) {
    const date = algiersDate(task.dueDate || task.createdAt);
    const item = {
      id: task.id,
      title: task.title.slice(0, 250),
      date,
      time: getTaskTime(task) || "",
      overdue: date < today,
      noDueDate: !task.dueDate,
      status: statusLabels[task.status] || task.status,
      done: task.status === "COMPLETED" || task.status === "VALIDATED",
      priority: task.priority,
      priorityLabel: priorityLabels[task.priority] || task.priority,
      project: (task.project.client?.companyName || task.project.name).slice(0, 200),
      notes: (getLatestRemarkText(task.description) || "").slice(0, 600),
      assignee: task.assignee?.name || "Non assigné",
      mine: task.assigneeId === user.id || (task.additionalAssigneeIds || []).includes(user.id),
      path: "/rendez-vous",
      canChange: canChangeTodayTask(user, task),
    };
    const size = Buffer.byteLength(JSON.stringify(item), "utf8");
    if (items.length >= 1000 || bytes + size > 2_500_000) {
      truncated = true;
      break;
    }
    bytes += size;
    items.push(item);
  }

  items.sort((a, b) => {
    if (a.done !== b.done) return a.done ? 1 : -1;
    const priority = (priorityOrder[a.priority] ?? 4) - (priorityOrder[b.priority] ?? 4);
    if (priority) return priority;
    if (a.time !== b.time) {
      if (!a.time) return 1;
      if (!b.time) return -1;
      return a.time.localeCompare(b.time);
    }
    return a.date.localeCompare(b.date) || a.title.localeCompare(b.title, "fr");
  });

  return {
    user: { id: user.id, name: user.name },
    today,
    scope,
    allowed,
    truncated,
    syncedAt: new Date().toISOString(),
    items,
  };
}
