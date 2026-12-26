import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { getSession, getCurrentUser } from "@/lib/auth";
import { getUnifiedCalendarAccess } from "@/lib/unifiedCalendarAccess";
import { userCanOpenDirectionPage } from "@/lib/directionAccess";
import { NON_RELANCE_APPOINTMENT_WHERE } from "@/lib/appointment-filters";
import { taskAssignedTo } from "@/lib/taskAssignees";
import { keepNextScheduledFollowUp } from "@/lib/next-followup";
import { isCancelledRdvCallComment, isProspectNotInterested } from "@/lib/followup-eligibility";
import { CallResult } from "@prisma/client";
import { getLatestRemarkText, isHiddenFollowUpNote } from "@/lib/remarks";

export const desktopHeaders = {
  "Cache-Control": "private, no-store, max-age=0",
  Vary: "Cookie",
};

export function desktopJson(body: unknown, status = 200) {
  return Response.json(body, { status, headers: desktopHeaders });
}

export async function getDesktopUser() {
  const session = await getSession();
  if (!session?.userId) return null;
  const user = await getCurrentUser();
  if (!user) return null;
  const account = await prisma.user.findUnique({
    where: { id: user.id },
    select: { status: true, emailVerified: true, isActive: true },
  });
  if (
    !account ||
    !account.isActive ||
    !account.emailVerified ||
    ["PENDING", "EMAIL_UNVERIFIED", "REJECTED", "SUSPENDED", "ARCHIVED"].includes(account.status)
  ) {
    return null;
  }
  return user;
}

const DAY = 24 * 60 * 60 * 1000;

export function algiersDate(date: Date): string {
  return new Date(date.getTime() + 60 * 60 * 1000).toISOString().slice(0, 10);
}

function algiersTime(date: Date): string {
  return new Date(date.getTime() + 60 * 60 * 1000).toISOString().slice(11, 16);
}

function startOfDay(date: string): Date {
  return new Date(`${date}T00:00:00+01:00`);
}

export function calendarRange(month: string) {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) return null;
  const [year, m] = month.split("-").map(Number);
  if (year < 2000 || year > 2100) return null;
  const first = new Date(Date.UTC(year, m - 1, 1));
  const offset = (first.getUTCDay() + 6) % 7;
  const gridStart = new Date(first.getTime() - offset * DAY).toISOString().slice(0, 10);
  const start = startOfDay(gridStart);
  return { start, end: new Date(start.getTime() + 42 * DAY) };
}

type Kind = "task" | "appointment" | "reminder";

interface DesktopItem {
  id: string;
  kind: Kind;
  title: string;
  date: string;
  time: string;
  endTime: string;
  startsAt: string;
  status: string;
  done: boolean;
  subtitle: string;
  location: string;
  phone: string;
  notes: string;
  assignee: string;
  assigneeId: string | null;
  mine: boolean;
  path: string;
}

const statuses: Record<string, string> = {
  TODO: "À faire",
  IN_PROGRESS: "En cours",
  COMPLETED: "Terminé",
  VALIDATED: "Validé",
  SCHEDULED: "Planifié",
  CANCELLED: "Annulé",
  NO_SHOW: "Absent",
  CONVERTED: "Converti",
  LOST: "Clôturé",
};

function clip(value: string | null | undefined, max = 600) {
  const text = (value || "").trim();
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

function join(...values: Array<string | null | undefined>) {
  return Array.from(new Set(values.map((v) => clip(v, 200)).filter(Boolean))).join(" · ");
}

export async function loadDesktopCalendar(
  user: { id: string; name: string; email: string; role: string },
  month: string,
  scope: "mine" | "all"
) {
  const range = calendarRange(month);
  if (!range) throw new Error("INVALID_MONTH");

  // The shared permission helpers fall back to defaults on database errors.
  // Fail this request instead, so the widget never receives broader access.
  if (user.role !== "ADMIN") {
    await prisma.directionAccessConfig.findUnique({
      where: { profileId: user.id },
      select: { profileId: true },
    });
  }

  const [access, followUpsAllowed] = await Promise.all([
    getUnifiedCalendarAccess(user),
    userCanOpenDirectionPage(user, "RELANCES"),
  ]);

  const now = new Date();
  const today = algiersDate(now);
  const todayStart = startOfDay(today);
  const upcomingEnd = new Date(todayStart.getTime() + 31 * DAY);
  const all = scope === "all";
  const manager = user.role === "ADMIN" || user.role === "SALES_DIRECTOR";

  const visible = { gte: range.start, lt: range.end };
  const upcoming = { gte: todayStart, lt: upcomingEnd };

  const taskDomains: Prisma.ProjectTaskWhereInput =
    access.technical && access.commercial
      ? {}
      : access.commercial
        ? { domain: "COMMERCIAL" }
        : { domain: { not: "COMMERCIAL" } };

  const openTask: Prisma.ProjectTaskWhereInput = { status: { in: ["TODO", "IN_PROGRESS"] } };

  const taskQuery =
    access.technical || access.commercial
      ? prisma.projectTask.findMany({
          where: {
            AND: [
              taskDomains,
              all ? {} : taskAssignedTo(user.id),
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
                  { dueDate: visible },
                  { dueDate: upcoming },
                  { dueDate: { lt: todayStart }, ...openTask },
                  { dueDate: null, createdAt: visible },
                  { dueDate: null, createdAt: upcoming },
                  { dueDate: null, createdAt: { lt: todayStart }, ...openTask },
                ],
              },
            ],
          },
          select: {
            id: true,
            title: true,
            description: true,
            status: true,
            priority: true,
            domain: true,
            dueDate: true,
            createdAt: true,
            assigneeId: true,
            additionalAssigneeIds: true,
            assignee: { select: { name: true } },
            project: { select: { name: true, client: { select: { companyName: true } } } },
          },
          orderBy: { dueDate: "asc" },
        })
      : Promise.resolve([]);

  const appointmentQuery = access.any
    ? prisma.appointment.findMany({
        where: {
          AND: [
            NON_RELANCE_APPOINTMENT_WHERE,
            all && access.appointments ? {} : { userId: user.id },
            { OR: [{ startTime: visible }, { startTime: upcoming }] },
          ],
        },
        select: {
          id: true,
          title: true,
          type: true,
          status: true,
          startTime: true,
          endTime: true,
          location: true,
          notes: true,
          userId: true,
          user: { select: { name: true } },
          prospect: { select: { companyName: true, phone: true, address: true } },
          client: { select: { companyName: true, phone: true, address: true } },
        },
        orderBy: { startTime: "asc" },
      })
    : Promise.resolve([]);

  // Load every scheduled follow-up before selecting the next one for each contact.
  const followUpQuery = followUpsAllowed
    ? prisma.followUp.findMany({
        where: {
          status: "SCHEDULED",
          ...(all && manager ? {} : { userId: user.id }),
        },
        select: {
          id: true,
          prospectId: true,
          clientId: true,
          userId: true,
          stepNumber: true,
          sourceType: true,
          delayLabel: true,
          scheduledAt: true,
          status: true,
          notes: true,
          user: { select: { name: true } },
          prospect: {
            select: { id: true, companyName: true, phone: true, rawState: true, callStatus: true, status: true },
          },
          client: { select: { id: true, companyName: true, phone: true } },
          appointment: { select: { title: true } },
        },
        orderBy: { scheduledAt: "asc" },
      })
    : Promise.resolve([]);

  const contactQuery = access.commercial
    ? prisma.calendarCommercialContact.findMany({
        where: {
          AND: [
            all
              ? manager
                ? {}
                : { OR: [{ assignedToId: user.id }, { createdById: user.id }] }
              : { assignedToId: user.id },
            {
              OR: [
                { scheduledAt: visible },
                { scheduledAt: upcoming },
                { scheduledAt: { lt: todayStart }, completed: false },
              ],
            },
          ],
        },
        orderBy: { scheduledAt: "asc" },
      })
    : Promise.resolve([]);

  const [tasks, appointments, followUps, contacts] = await Promise.all([
    taskQuery,
    appointmentQuery,
    followUpQuery,
    contactQuery,
  ]);

  const clientIds = Array.from(
    new Set(followUps.map((f) => f.clientId).filter((id): id is string => Boolean(id)))
  );
  const notInterestedClients = new Set<string>();
  if (clientIds.length) {
    const calls = await prisma.call.findMany({
      where: { clientId: { in: clientIds } },
      orderBy: { calledAt: "desc" },
      select: { clientId: true, result: true, comment: true },
    });
    const seen = new Set<string>();
    for (const call of calls) {
      if (!call.clientId || seen.has(call.clientId)) continue;
      seen.add(call.clientId);
      if (call.result === CallResult.NOT_INTERESTED && !isCancelledRdvCallComment(call.comment)) {
        notInterestedClients.add(call.clientId);
      }
    }
  }

  const visibleFollowUps = keepNextScheduledFollowUp(
    followUps.filter(
      (f) =>
        !(f.prospect && isProspectNotInterested(f.prospect)) &&
        !(f.clientId && notInterestedClients.has(f.clientId))
    )
  );

  const contactUserIds = Array.from(new Set(contacts.map((c) => c.assignedToId)));
  const contactUsers = contactUserIds.length
    ? await prisma.user.findMany({
        where: { id: { in: contactUserIds } },
        select: { id: true, name: true },
      })
    : [];
  const contactNames = new Map(contactUsers.map((u) => [u.id, u.name]));

  const items: DesktopItem[] = [];

  function add(
    kind: Kind,
    id: string,
    date: Date,
    values: Partial<DesktopItem> & { title: string; status: string; done: boolean; path: string }
  ) {
    items.push({
      id: `${kind}:${id}`,
      kind,
      date: algiersDate(date),
      time: kind === "task" ? "" : algiersTime(date),
      endTime: "",
      startsAt: date.toISOString(),
      subtitle: "",
      location: "",
      phone: "",
      notes: "",
      assignee: "",
      assigneeId: null,
      mine: false,
      ...values,
      status: statuses[values.status] || values.status,
    });
  }

  for (const task of tasks) {
    add("task", task.id, task.dueDate || task.createdAt, {
      title: clip(task.title, 250),
      status: task.status,
      done: task.status === "COMPLETED" || task.status === "VALIDATED",
      subtitle: join(
        task.project.client?.companyName || task.project.name,
        task.priority === "URGENT" ? "Urgent" : task.priority === "HIGH" ? "Priorité haute" : "",
        task.dueDate ? "" : "Sans échéance"
      ),
      notes: clip(getLatestRemarkText(task.description)),
      assignee: task.assignee?.name || "Non assigné",
      assigneeId: task.assigneeId,
      mine: task.assigneeId === user.id || (task.additionalAssigneeIds || []).includes(user.id),
      path: "/rendez-vous",
    });
  }

  for (const appointment of appointments) {
    const contact = appointment.client || appointment.prospect;
    add("appointment", appointment.id, appointment.startTime, {
      title: clip(appointment.title, 250),
      endTime: algiersTime(appointment.endTime),
      status: appointment.status,
      done: appointment.status !== "SCHEDULED",
      subtitle: join(contact?.companyName),
      location: clip(appointment.location || contact?.address, 250),
      phone: clip(contact?.phone, 80),
      notes: clip(getLatestRemarkText(appointment.notes)),
      assignee: appointment.user?.name || "",
      assigneeId: appointment.userId,
      mine: appointment.userId === user.id,
      path: "/rendez-vous",
    });
  }

  for (const followUp of visibleFollowUps) {
    const t = followUp.scheduledAt.getTime();
    const inRange =
      (t >= range.start.getTime() && t < range.end.getTime()) ||
      t < upcomingEnd.getTime();
    if (!inRange) continue;
    const contact = followUp.prospect || followUp.client;
    const note = getLatestRemarkText(followUp.notes);
    add("reminder", `followup:${followUp.id}`, followUp.scheduledAt, {
      title: clip(`Relance — ${contact?.companyName || followUp.appointment?.title || "Contact commercial"}`, 250),
      status: followUp.status,
      done: false,
      subtitle: join("Relance commerciale", followUp.delayLabel),
      phone: clip(contact?.phone, 80),
      notes: isHiddenFollowUpNote(note) ? "" : clip(note),
      assignee: followUp.user?.name || "",
      assigneeId: followUp.userId,
      mine: followUp.userId === user.id,
      path:
        followUp.sourceType === "RDV_COMPLETED" || followUp.sourceType === "RDV_CANCELLED"
          ? "/relances?tab=rdv"
          : "/relances",
    });
  }

  for (const contact of contacts) {
    add("reminder", `contact:${contact.id}`, contact.scheduledAt, {
      title: clip(`Contacter ${contact.name}`, 250),
      status: contact.completed ? "COMPLETED" : "SCHEDULED",
      done: contact.completed,
      subtitle: join("Contact commercial", contact.channel),
      phone: clip(contact.phone, 80),
      notes: clip(getLatestRemarkText(contact.notes)),
      assignee: contactNames.get(contact.assignedToId) || "Collaborateur supprimé",
      assigneeId: contact.assignedToId,
      mine: contact.assignedToId === user.id,
      path: "/rendez-vous",
    });
  }

  items.sort((a, b) => {
    const byDate = a.date.localeCompare(b.date);
    if (byDate) return byDate;
    if (!a.time && b.time) return -1;
    if (a.time && !b.time) return 1;
    return a.startsAt.localeCompare(b.startsAt) || a.id.localeCompare(b.id);
  });

  // Keep the response below serverless size limits. Prioritize the displayed
  // month and upcoming items over a very long history of overdue reminders.
  const priority = (item: DesktopItem) => {
    const t = new Date(item.startsAt).getTime();
    if (t >= range.start.getTime() && t < range.end.getTime()) return 0;
    if (t >= todayStart.getTime()) return 1;
    return 2;
  };
  let selected = items;
  let truncated = false;
  let bytes = 0;
  const keep = new Set<string>();
  const prioritized = items
    .map((item, index) => ({ item, index, priority: priority(item) }))
    .sort((a, b) => {
      if (a.priority !== b.priority) return a.priority - b.priority;
      return a.priority === 2 ? b.index - a.index : a.index - b.index;
    });
  for (const { item } of prioritized) {
    const size = Buffer.byteLength(JSON.stringify(item), "utf8");
    if (keep.size >= 2500 || bytes + size > 2_500_000) {
      truncated = true;
      break;
    }
    keep.add(item.id);
    bytes += size;
  }
  if (truncated) selected = items.filter((item) => keep.has(item.id));

  return {
    user: { id: user.id, name: user.name, email: user.email, role: user.role },
    month,
    scope,
    syncedAt: now.toISOString(),
    today,
    truncated,
    access: {
      tasks: access.technical || access.commercial,
      appointments: access.any,
      reminders: followUpsAllowed || access.commercial,
    },
    canViewTeam: access.any || followUpsAllowed,
    items: selected,
  };
}
