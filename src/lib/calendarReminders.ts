import { createHash } from "node:crypto";
import { prisma } from "@/lib/prisma";
import { getTaskAssigneeIds } from "@/lib/taskAssignees";
import { getTaskStart } from "@/lib/taskTime";
import { findPushDocuments, getPushSubscriptions, pushCommand, sendPushToSubscription } from "@/lib/webPush";
import { pushCategory } from "@/lib/pushCategories";
import { deliverDesktopNotifications, desktopPushUsers } from "@/lib/desktopPush";
import { androidPushUsers, deliverAndroidNotifications } from "@/lib/androidPush";

const MINUTE = 60 * 1000;
const DAY = 24 * 60 * MINUTE;
const DELIVERIES = "CalendarReminderDeliveries";

export type CalendarReminder = {
  id: string;
  userId: string;
  title: string;
  message: string;
  type: "TASK" | "APPOINTMENT";
  link: string;
  startTime: string;
};

function reminderId(userId: string, kind: string, id: string, start: Date) {
  return "reminder-" + createHash("sha256")
    .update(`${userId}:${kind}:${id}:${start.toISOString()}`)
    .digest("hex");
}

export async function findCalendarReminders(userIds: string[], now = new Date(), horizonMs = 30 * MINUTE) {
  const reminders: CalendarReminder[] = [];
  if (!userIds.length) return reminders;
  const end = new Date(now.getTime() + horizonMs);

  const [appointments, tasks] = await Promise.all([
    prisma.appointment.findMany({
      where: {
        userId: { in: userIds },
        status: "SCHEDULED",
        startTime: { gt: now, lte: end },
      },
      select: { id: true, title: true, startTime: true, userId: true, location: true },
    }),
    prisma.projectTask.findMany({
      where: {
        status: { in: ["TODO", "IN_PROGRESS"] },
        dueDate: { gte: new Date(now.getTime() - 2 * DAY), lte: new Date(end.getTime() + 2 * DAY) },
        OR: [
          { assigneeId: { in: userIds } },
          { additionalAssigneeIds: { hasSome: userIds } },
          { assigneeId: null },
          { assigneeId: { isSet: false } },
        ],
      },
      select: {
        id: true,
        title: true,
        dueDate: true,
        dueTime: true,
        assigneeId: true,
        additionalAssigneeIds: true,
        project: { select: { managerId: true } },
      },
    }),
  ]);

  const users = new Set(userIds);
  const format = (date: Date) =>
    date.toLocaleTimeString("fr-FR", { timeZone: "Africa/Algiers", hour: "2-digit", minute: "2-digit" });
  const remaining = (date: Date) => Math.max(1, Math.ceil((date.getTime() - now.getTime()) / MINUTE));

  for (const appointment of appointments) {
    const start = appointment.startTime;
    reminders.push({
      id: reminderId(appointment.userId, "appointment", appointment.id, start),
      userId: appointment.userId,
      title: `Rendez-vous dans ${remaining(start)} min`,
      message: `${appointment.title} — à ${format(start)}${appointment.location ? ` — ${appointment.location}` : ""}`,
      type: "APPOINTMENT",
      link: "/rendez-vous",
      startTime: start.toISOString(),
    });
  }

  const relevantTasks = tasks.filter((task) => {
    const start = getTaskStart(task);
    return start && start > now && start <= end;
  });
  const unassigned = relevantTasks.filter((task) => !getTaskAssigneeIds(task).length);
  const creators = unassigned.length
    ? await prisma.auditLog.findMany({
        where: { action: "CREATE_TASK", entityId: { in: unassigned.map((task) => task.id) } },
        select: { entityId: true, userId: true },
      })
    : [];
  const creatorMap = new Map(creators.map((entry) => [entry.entityId, entry.userId]));

  for (const task of relevantTasks) {
    const start = getTaskStart(task)!;
    let recipients = getTaskAssigneeIds(task);
    if (!recipients.length) {
      const fallback = creatorMap.get(task.id) || task.project.managerId;
      if (fallback) recipients = [fallback];
    }
    for (const userId of recipients) {
      if (!users.has(userId)) continue;
      reminders.push({
        id: reminderId(userId, "task", task.id, start),
        userId,
        title: `Tâche dans ${remaining(start)} min`,
        message: `${task.title} — à ${format(start)}`,
        type: "TASK",
        link: "/rendez-vous",
        startTime: start.toISOString(),
      });
    }
  }
  return reminders;
}

async function claim(reminder: CalendarReminder, now: Date) {
  try {
    const result = await pushCommand({
      update: DELIVERIES,
      updates: [{
        q: { _id: reminder.id },
        u: {
          $setOnInsert: {
            userId: reminder.userId,
            title: reminder.title,
            message: reminder.message,
            type: reminder.type,
            link: reminder.link,
            startTime: reminder.startTime,
            createdAt: now.toISOString(),
          },
        },
        upsert: true,
      }],
    });
    return Number(result?.nUpserted ?? result?.upserted?.length ?? 0) > 0;
  } catch (error: any) {
    const existing = await findPushDocuments(DELIVERIES, { _id: reminder.id });
    if (existing.length) return false;
    throw error;
  }
}

export async function processCalendarReminders(currentUserId?: string) {
  const now = new Date();
  const subscriptions = await getPushSubscriptions({});
  const candidates = new Set(subscriptions.map((s) => s.userId));
  try {
    for (const userId of await desktopPushUsers()) candidates.add(userId);
  } catch (error) {
    console.warn("Impossible de charger les abonnements Windows :", error instanceof Error ? error.message : error);
  }
  try {
    for (const userId of await androidPushUsers()) candidates.add(userId);
  } catch (error) {
    console.warn("Impossible de charger les abonnements Android :", error instanceof Error ? error.message : error);
  }
  if (currentUserId) candidates.add(currentUserId);
  if (!candidates.size) return;

  const active = await prisma.user.findMany({
    where: { id: { in: [...candidates] }, isActive: true },
    select: { id: true },
  });
  const reminders = await findCalendarReminders(active.map((u) => u.id), now);
  if (!reminders.length) return;

  const existing = await findPushDocuments(DELIVERIES, { _id: { $in: reminders.map((r) => r.id) } });
  const delivered = new Set(existing.map((r) => r._id));

  for (const reminder of reminders) {
    if (delivered.has(reminder.id)) continue;
    if (!(await claim(reminder, now))) continue;

    const data = {
      userId: reminder.userId,
      title: reminder.title,
      message: reminder.message,
      type: reminder.type,
      link: reminder.link,
    };
    try {
      await prisma.notification.create({ data: { id: reminder.id, ...data } });
    } catch (error) {
      console.warn("Impossible d'enregistrer le rappel :", error instanceof Error ? error.message : error);
    }

    const category = pushCategory(reminder.type);
    await deliverDesktopNotifications([{ ...data, tag: reminder.id }]);
    await deliverAndroidNotifications([{ ...data, tag: reminder.id }]);
    await Promise.allSettled(
      subscriptions
        .filter((s) => s.userId === reminder.userId && s.categories?.includes(category))
        .map((s) => sendPushToSubscription(s, { ...data, tag: reminder.id }))
    );
  }
}
