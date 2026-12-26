import { after } from "next/server";
import type { Prisma, ProjectTask } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { isBlockedEmailRecipient, sendEmail } from "@/lib/email";
import { DEFAULT_CALENDAR_ATTENDEES } from "@/lib/googleCalendar";
import { getTaskAssigneeIds, sameTaskAssignees } from "@/lib/taskAssignees";

type Method = "REQUEST" | "CANCEL";

export type TaskCalendarSnapshot = Pick<
  ProjectTask,
  "id" | "title" | "description" | "priority" | "dueDate" | "createdAt" | "assigneeId" | "additionalAssigneeIds" | "projectId"
> & {
  clientName?: string | null;
};

type Job =
  | { kind: "created" | "updated"; id: string; previous?: TaskCalendarSnapshot | null }
  | { kind: "deleted"; task: TaskCalendarSnapshot };

const queues = new Map<string, Promise<unknown>>();
let lastSequence = 0;

function nextSequence() {
  lastSequence = Math.max(Math.floor(Date.now() / 1000), lastSequence + 1);
  return lastSequence;
}

function escapeHtml(value: string) {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function escapeIcs(value: string) {
  return value
    .replace(/\\/g, "\\\\")
    .replace(/\r\n|\r|\n/g, "\\n")
    .replace(/,/g, "\\,")
    .replace(/;/g, "\\;");
}

function foldLine(line: string) {
  const parts: string[] = [];
  let current = "";
  let bytes = 0;
  for (const char of line) {
    const size = Buffer.byteLength(char, "utf8");
    if (bytes + size > 75) {
      parts.push(current);
      current = " ";
      bytes = 1;
    }
    current += char;
    bytes += size;
  }
  parts.push(current);
  return parts.join("\r\n");
}

function calendarDay(date: Date) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "Africa/Algiers",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const get = (type: string) => parts.find((p) => p.type === type)?.value || "";
  return `${get("year")}${get("month")}${get("day")}`;
}

function organizerEmail() {
  const from = process.env.SMTP_FROM?.trim() || "";
  const match = from.match(/<([^>]+)>/);
  return (match ? match[1] : process.env.SMTP_USER?.trim() || "agenda@vectora.local").trim();
}

function normalizeEmails(emails: (string | null | undefined)[]) {
  return Array.from(
    new Set(
      emails
        .filter((email): email is string => Boolean(email?.trim()))
        .map((email) => email.trim().toLowerCase())
        .filter((email) => !isBlockedEmailRecipient(email))
    )
  );
}

export function taskCalendarChanged(previous: TaskCalendarSnapshot, current: TaskCalendarSnapshot) {
  return (
    previous.title !== current.title ||
    (previous.description || "") !== (current.description || "") ||
    previous.priority !== current.priority ||
    (previous.dueDate?.getTime() ?? null) !== (current.dueDate?.getTime() ?? null) ||
    !sameTaskAssignees(getTaskAssigneeIds(previous), getTaskAssigneeIds(current))
  );
}

export async function getTaskCalendarSnapshot(id: string): Promise<TaskCalendarSnapshot | null> {
  try {
    const task = await prisma.projectTask.findUnique({
      where: { id },
      include: { project: { select: { client: { select: { companyName: true } } } } },
    });
    if (!task) return null;
    return { ...task, clientName: task.project.client?.companyName || null };
  } catch (error) {
    console.warn("Lecture de la tâche pour Google Agenda impossible:", error);
    return null;
  }
}

export async function getTasksCalendarSnapshots(where: Prisma.ProjectTaskWhereInput): Promise<TaskCalendarSnapshot[]> {
  try {
    const tasks = await prisma.projectTask.findMany({
      where,
      include: { project: { select: { client: { select: { companyName: true } } } } },
    });
    return tasks.map((task) => ({ ...task, clientName: task.project.client?.companyName || null }));
  } catch (error) {
    console.warn("Lecture des tâches pour Google Agenda impossible:", error);
    return [];
  }
}

async function loadUsers(ids: string[]) {
  if (!ids.length) return [];
  const users = await prisma.user.findMany({
    where: { id: { in: ids }, isActive: true },
    select: { id: true, name: true, email: true },
  });
  return ids.flatMap((id) => users.filter((u) => u.id === id));
}

async function deliver(
  task: TaskCalendarSnapshot,
  method: Method,
  attendees: string[],
  assigneeNames: string[],
  kind: "created" | "updated" | "deleted"
) {
  if (!attendees.length) return false;
  const date = task.dueDate || task.createdAt;
  const start = calendarDay(date);
  const startDate = new Date(`${start.slice(0, 4)}-${start.slice(4, 6)}-${start.slice(6, 8)}T00:00:00Z`);
  const end = new Date(startDate.getTime() + 86400000).toISOString().slice(0, 10).replace(/-/g, "");
  const title = task.clientName
    ? `[Tâche CRM] ${task.title} — ${task.clientName}`
    : `[Tâche CRM] ${task.title}`;
  const appUrl = (process.env.NEXT_PUBLIC_APP_URL || "https://erp.boostera.dz").replace(/\/$/, "");
  const description = [
    task.clientName
      ? task.clientName.endsWith(" (Prospect)")
        ? `Prospect : ${task.clientName.slice(0, -" (Prospect)".length)}`
        : `Client : ${task.clientName}`
      : "",
    assigneeNames.length ? `Collaborateurs assignés : ${assigneeNames.join(", ")}` : "",
    `Priorité : ${task.priority}`,
    task.description ? `Description : ${task.description}` : "",
    `Tâche gérée dans le CRM Vectora Digital : ${appUrl}/projets/${task.projectId}`,
  ].filter(Boolean).join("\n");

  const googleParams = new URLSearchParams({
    action: "TEMPLATE",
    text: title,
    dates: `${start}/${end}`,
    details: description,
  });
  const googleUrl = `https://calendar.google.com/calendar/render?${googleParams.toString()}`;
  const now = new Date().toISOString().replace(/-|:|\.\d+/g, "");

  const ics = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Vectora Digital CRM//FR",
    "CALSCALE:GREGORIAN",
    `METHOD:${method}`,
    "BEGIN:VEVENT",
    `UID:task-${task.id}@vectora.crm`,
    `DTSTAMP:${now}`,
    `DTSTART;VALUE=DATE:${start}`,
    `DTEND;VALUE=DATE:${end}`,
    `SUMMARY:${escapeIcs(title)}`,
    `DESCRIPTION:${escapeIcs(description)}`,
    `ORGANIZER:mailto:${organizerEmail()}`,
    ...attendees.map(
      (email) => `ATTENDEE;CUTYPE=INDIVIDUAL;ROLE=REQ-PARTICIPANT;PARTSTAT=NEEDS-ACTION;RSVP=TRUE:mailto:${email}`
    ),
    `SEQUENCE:${nextSequence()}`,
    "TRANSP:TRANSPARENT",
    method === "CANCEL" ? "STATUS:CANCELLED" : "STATUS:CONFIRMED",
    "END:VEVENT",
    "END:VCALENDAR",
  ].map(foldLine).join("\r\n") + "\r\n";

  const when = `${start.slice(6, 8)}/${start.slice(4, 6)}/${start.slice(0, 4)}`;
  const subject =
    method === "CANCEL"
      ? `Tâche retirée de l'agenda : ${task.title}`
      : kind === "created"
        ? `Tâche planifiée : ${task.title} — ${when}`
        : `Tâche mise à jour : ${task.title} — ${when}`;
  const message =
    method === "CANCEL"
      ? `La tâche « ${task.title} » a été retirée de votre agenda.`
      : `La tâche « ${task.title} » est planifiée le ${when}. L'invitation Google Agenda est jointe à cet e-mail.`;

  const result = await sendEmail({
    to: attendees.join(", "),
    subject: subject.replace(/[\r\n]+/g, " "),
    text: method === "CANCEL" ? message : `${message}\n\nGoogle Agenda : ${googleUrl}`,
    html:
      `<p>${escapeHtml(message)}</p>` +
      (method === "CANCEL" ? "" : `<p><a href="${escapeHtml(googleUrl)}">Ajouter à Google Agenda</a></p>`),
    icalEvent: { method, content: ics },
  });
  return Boolean(result.success && !result.skipped);
}

async function runJob(job: Job): Promise<boolean> {
  if (job.kind === "deleted") {
    if (!job.task.dueDate) return false;
    const users = await loadUsers(getTaskAssigneeIds(job.task));
    return deliver(
      job.task,
      "CANCEL",
      normalizeEmails([...DEFAULT_CALENDAR_ATTENDEES, ...users.map((u) => u.email)]),
      users.map((u) => u.name),
      "deleted"
    );
  }

  const task = await prisma.projectTask.findUnique({
    where: { id: job.id },
    include: { project: { select: { client: { select: { companyName: true } } } } },
  });
  if (!task) return false;
  const current: TaskCalendarSnapshot = { ...task, clientName: task.project.client?.companyName || null };
  const previous = job.previous;
  if (job.kind === "updated" && previous && !taskCalendarChanged(previous, current)) return false;

  const users = await loadUsers(getTaskAssigneeIds(current));
  const attendees = normalizeEmails([...DEFAULT_CALENDAR_ATTENDEES, ...users.map((u) => u.email)]);
  const previousUsers = previous ? await loadUsers(getTaskAssigneeIds(previous)) : [];

  if (!current.dueDate) {
    if (!previous?.dueDate) return false;
    return deliver(
      { ...previous, clientName: previous.clientName || current.clientName },
      "CANCEL",
      normalizeEmails([...DEFAULT_CALENDAR_ATTENDEES, ...previousUsers.map((u) => u.email)]),
      previousUsers.map((u) => u.name),
      "updated"
    );
  }

  const sent = await deliver(current, "REQUEST", attendees, users.map((u) => u.name), job.kind);
  if (previous?.dueDate) {
    const removed = normalizeEmails(previousUsers.map((u) => u.email)).filter((email) => !attendees.includes(email));
    if (removed.length) {
      await deliver(current, "CANCEL", removed, users.map((u) => u.name), "updated");
    }
  }
  return sent;
}

function execute(job: Job): Promise<boolean> {
  const id = job.kind === "deleted" ? job.task.id : job.id;
  const previous = queues.get(id) || Promise.resolve();
  const result = previous
    .catch(() => {})
    .then(() => runJob(job))
    .catch((error) => {
      console.warn("Invitation Google Agenda de la tâche non envoyée:", error);
      return false;
    });
  queues.set(id, result);
  void result.finally(() => {
    if (queues.get(id) === result) queues.delete(id);
  });
  return result;
}

async function runJobs(jobs: Job[]) {
  for (let i = 0; i < jobs.length; i += 3) {
    await Promise.all(jobs.slice(i, i + 3).map(execute));
  }
}

async function schedule(jobs: Job[]) {
  if (!jobs.length) return;
  try {
    after(() => runJobs(jobs));
  } catch {
    await runJobs(jobs);
  }
}

export async function scheduleTaskCalendarSync(
  ids: string | string[],
  kind: "created" | "updated" = "created",
  previous?: TaskCalendarSnapshot | null
) {
  const list = Array.isArray(ids) ? ids : [ids];
  await schedule(list.map((id) => ({ kind, id, previous })));
}

export async function scheduleTaskCalendarCancellation(
  tasks: TaskCalendarSnapshot | TaskCalendarSnapshot[] | null
) {
  if (!tasks) return;
  const list = Array.isArray(tasks) ? tasks : [tasks];
  await schedule(list.filter((task) => task.dueDate).map((task) => ({ kind: "deleted" as const, task })));
}

export async function sendTaskCalendarInviteNow(id: string) {
  return execute({ kind: "created", id });
}
