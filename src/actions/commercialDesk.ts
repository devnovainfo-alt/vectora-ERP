"use server";

import { prisma } from "@/lib/prisma";
import { taskAssignedTo } from "@/lib/taskAssignees";
import { requireAuth } from "@/lib/auth";
import { CallResult, FollowUpStatus, Prisma, TaskPriority, TaskStatus } from "@prisma/client";
import { revalidatePath } from "next/cache";
import { appendRemarkToNotes, parseRemarks } from "@/lib/remarks";
import { logFollowUpCallAction } from "@/actions/followups";
import { assertCanAddToFollowUp, closeNotInterestedFollowUps } from "@/lib/close-not-interested-followups";
import { isProspectNotInterested } from "@/lib/followup-eligibility";
import { keepNextScheduledFollowUp } from "@/lib/next-followup";
import {
  COMMERCIAL_CALL_SOURCE,
  COMMERCIAL_RELANCE_SOURCE,
} from "@/lib/manual-followup";

function isSalesManager(role: string) {
  return role === "ADMIN" || role === "SALES_DIRECTOR";
}

function parseAlgiersDateTime(value: string) {
  const trimmed = value.trim();
  const local = trimmed.match(/^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})(?::\d{2})?$/);
  const parsed = local
    ? new Date(`${local[1]}T${local[2]}:00+01:00`)
    : new Date(trimmed);
  if (Number.isNaN(parsed.getTime())) {
    throw new Error("Date d'appel invalide.");
  }
  return { parsed, time: local?.[2] || "10:00" };
}

function revalidateCommercialSchedule() {
  revalidatePath("/relances");
  revalidatePath("/calendrier-commercial");
  revalidatePath("/rendez-vous");
  revalidatePath("/production");
}

async function ensureCommercialProject(params: { prospectId?: string; clientId?: string }) {
  if (params.prospectId) {
    const prospect = await prisma.prospect.findUnique({
      where: { id: params.prospectId },
      select: { id: true, companyName: true },
    });
    if (!prospect) throw new Error("Prospect introuvable.");
    const code = `PROSPECT-${prospect.id}`;
    const existing = await prisma.project.findUnique({ where: { code } });
    if (existing) return existing;
    try {
      return await prisma.project.create({
        data: {
          prospectId: prospect.id,
          name: `Régie & Tâches — ${prospect.companyName}`,
          code,
          description: "Projet créé automatiquement pour le suivi des tâches du prospect.",
          status: "IN_PRODUCTION",
        },
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
        const raced = await prisma.project.findUnique({ where: { code } });
        if (raced) return raced;
      }
      throw error;
    }
  }

  if (!params.clientId) throw new Error("Choisissez un prospect ou un client.");
  const existing = await prisma.project.findFirst({
    where: { clientId: params.clientId, status: { notIn: ["COMPLETED", "CANCELLED"] } },
    orderBy: { createdAt: "desc" },
  });
  if (existing) return existing;
  const count = await prisma.project.count({ where: { code: { not: { startsWith: "PROSPECT-" } } } });
  const client = await prisma.client.findUnique({
    where: { id: params.clientId },
    select: { companyName: true },
  });
  return prisma.project.create({
    data: {
      clientId: params.clientId,
      name: `Régie & Tâches — ${client?.companyName || "Client"}`,
      code: `PRJ-${new Date().getFullYear()}-${String(count + 1).padStart(3, "0")}`,
      description: "Projet créé automatiquement pour le suivi des tâches directes du client.",
      status: "IN_PRODUCTION",
    },
  });
}

async function ensureScheduledCommercialTask(params: {
  userId: string;
  prospectId?: string;
  clientId?: string;
  scheduledAt: Date;
  dueTime: string;
  title: string;
  notes: string;
}) {
  const project = await ensureCommercialProject({
    prospectId: params.prospectId,
    clientId: params.clientId,
  });
  const existing = await prisma.projectTask.findFirst({
    where: {
      projectId: project.id,
      domain: "COMMERCIAL",
      title: params.title,
      dueDate: params.scheduledAt,
      dueTime: params.dueTime,
      status: { notIn: [TaskStatus.COMPLETED, TaskStatus.VALIDATED] },
    },
    select: { id: true },
  });
  if (existing) return existing.id;

  const lastTask = await prisma.projectTask.findFirst({
    where: { status: TaskStatus.TODO },
    orderBy: { orderIndex: "desc" },
    select: { orderIndex: true },
  });
  const task = await prisma.projectTask.create({
    data: {
      projectId: project.id,
      assigneeId: params.userId,
      title: params.title,
      description: params.notes,
      status: TaskStatus.TODO,
      priority: TaskPriority.MEDIUM,
      dueDate: params.scheduledAt,
      dueTime: params.dueTime,
      domain: "COMMERCIAL",
      orderIndex: (lastTask?.orderIndex ?? 0) + 1,
    },
  });
  return task.id;
}

function contactRemarks(notes: string | null) {
  return parseRemarks(notes)
    .slice(0, 4)
    .map((entry) => ({
      t: entry.t,
      by: entry.by || null,
      text: entry.text,
    }));
}

async function assertContactAccess(
  user: { id: string; role: string },
  prospectId?: string,
  clientId?: string
) {
  if (prospectId) {
    const prospect = await prisma.prospect.findUnique({
      where: { id: prospectId },
      select: { assignedToId: true },
    });
    if (!prospect) throw new Error("Prospect introuvable.");
    if (!isSalesManager(user.role) && prospect.assignedToId !== user.id) {
      throw new Error("Ce prospect n'est pas dans votre portefeuille.");
    }
    return;
  }
  if (clientId) {
    const client = await prisma.client.findUnique({
      where: { id: clientId },
      select: { assignedToId: true },
    });
    if (!client) throw new Error("Client introuvable.");
    if (!isSalesManager(user.role) && client.assignedToId !== user.id) {
      throw new Error("Ce client n'est pas dans votre portefeuille.");
    }
    return;
  }
  throw new Error("Choisissez un prospect ou un client.");
}

async function assertFollowUpAccess(user: { id: string; role: string }, followUpId: string) {
  const followUp = await prisma.followUp.findUnique({
    where: { id: followUpId },
    select: { id: true, userId: true, status: true, prospectId: true, clientId: true },
  });
  if (!followUp) throw new Error("Appel ou relance introuvable.");
  if (!isSalesManager(user.role) && followUp.userId !== user.id) {
    throw new Error("Cet appel ne fait pas partie de votre programme.");
  }
  return followUp;
}

export async function getCommercialDeskData() {
  const user = await requireAuth();
  try {
    await closeNotInterestedFollowUps();
  } catch (closeErr) {
    console.error("Close not-interested follow-ups error in commercial desk:", closeErr);
  }
  const manager = isSalesManager(user.role);
  const ownerFilter = manager ? {} : { assignedToId: user.id };
  const horizon = new Date();
  horizon.setDate(horizon.getDate() - 45);

  const [prospects, clients, followUps, olderFollowUps, tasks] = await Promise.all([
    prisma.prospect.findMany({
      where: ownerFilter,
      select: {
        id: true,
        companyName: true,
        contactName: true,
        phone: true,
        notes: true,
        status: true,
        callStatus: true,
        rawState: true,
      },
      orderBy: { companyName: "asc" },
      take: 400,
    }),
    prisma.client.findMany({
      where: ownerFilter,
      select: {
        id: true,
        companyName: true,
        contactName: true,
        phone: true,
        notes: true,
        status: true,
      },
      orderBy: { companyName: "asc" },
      take: 400,
    }),
    prisma.followUp.findMany({
      where: {
        status: FollowUpStatus.SCHEDULED,
        scheduledAt: { gte: horizon },
        ...(manager ? {} : { userId: user.id }),
      },
      select: {
        id: true,
        scheduledAt: true,
        notes: true,
        sourceType: true,
        delayLabel: true,
        stepNumber: true,
        prospectId: true,
        clientId: true,
        prospect: { select: { id: true, companyName: true, phone: true, contactName: true } },
        client: { select: { id: true, companyName: true, phone: true, contactName: true } },
      },
      orderBy: { scheduledAt: "asc" },
      take: 250,
    }),
    prisma.followUp.findMany({
      where: {
        status: FollowUpStatus.SCHEDULED,
        scheduledAt: { lt: horizon },
        ...(manager ? {} : { userId: user.id }),
      },
      select: {
        id: true,
        scheduledAt: true,
        notes: true,
        sourceType: true,
        delayLabel: true,
        stepNumber: true,
        prospectId: true,
        clientId: true,
        prospect: { select: { id: true, companyName: true, phone: true, contactName: true } },
        client: { select: { id: true, companyName: true, phone: true, contactName: true } },
      },
      orderBy: { scheduledAt: "asc" },
      take: 40,
    }),
    prisma.projectTask.findMany({
      where: {
        domain: "COMMERCIAL",
        status: { notIn: ["VALIDATED", "COMPLETED"] },
        ...(manager ? {} : taskAssignedTo(user.id)),
      },
      select: {
        id: true,
        title: true,
        dueDate: true,
        status: true,
        project: { select: { name: true, client: { select: { companyName: true } } } },
      },
      orderBy: { dueDate: "asc" },
      take: 200,
    }),
  ]);

  return {
    prospects: prospects
      .filter((item) => !isProspectNotInterested(item))
      .map((item) => ({
      id: item.id,
      companyName: item.companyName,
      contactName: item.contactName,
      phone: item.phone,
      status: item.status,
      callStatus: item.callStatus,
      remarks: contactRemarks(item.notes),
    })),
    clients: clients.map((item) => ({
      id: item.id,
      companyName: item.companyName,
      contactName: item.contactName,
      phone: item.phone,
      status: item.status,
      remarks: contactRemarks(item.notes),
    })),
    followUps: keepNextScheduledFollowUp([...olderFollowUps, ...followUps]).map((item) => ({
      ...item,
      scheduledAt: item.scheduledAt.toISOString(),
    })),
    tasks: tasks.map((task) => ({
      id: task.id,
      title: task.title,
      dueDate: task.dueDate ? task.dueDate.toISOString() : null,
      status: task.status,
      clientName: task.project.client?.companyName || task.project.name || "",
    })),
  };
}

export async function scheduleCommercialActivity(data: {
  kind: "CALL" | "FOLLOWUP";
  prospectId?: string;
  clientId?: string;
  scheduledAt: string;
  notes?: string;
}) {
  const user = await requireAuth();
  await assertContactAccess(user, data.prospectId, data.clientId);
  await assertCanAddToFollowUp({ prospectId: data.prospectId, clientId: data.clientId });
  const { parsed: scheduledAt, time } = parseAlgiersDateTime(data.scheduledAt);
  const sourceType = data.kind === "CALL" ? COMMERCIAL_CALL_SOURCE : COMMERCIAL_RELANCE_SOURCE;
  const label = data.kind === "CALL" ? "Appel programmé" : "Relance programmée";
  const notes = data.notes?.trim() || label;

  const existing = await prisma.followUp.findFirst({
    where: {
      prospectId: data.prospectId || null,
      clientId: data.clientId || null,
      sourceType,
      scheduledAt,
      status: FollowUpStatus.SCHEDULED,
    },
    select: { id: true },
  });

  const followUp = existing
    ? existing
    : await prisma.followUp.create({
        data: {
          prospectId: data.prospectId || null,
          clientId: data.clientId || null,
          userId: user.id,
          stepNumber: 1,
          sourceType,
          delayLabel: label,
          scheduledAt,
          status: FollowUpStatus.SCHEDULED,
          notes,
        },
      });

  const contactName = data.prospectId
    ? (await prisma.prospect.findUnique({ where: { id: data.prospectId }, select: { companyName: true } }))?.companyName
    : (await prisma.client.findUnique({ where: { id: data.clientId }, select: { companyName: true } }))?.companyName;
  const taskTitle = `${data.kind === "CALL" ? "Appel" : "Relance"} · ${contactName || "Contact"} · ${time}`;
  const taskId = await ensureScheduledCommercialTask({
    userId: user.id,
    prospectId: data.prospectId,
    clientId: data.clientId,
    scheduledAt,
    dueTime: time,
    title: taskTitle,
    notes,
  });

  revalidateCommercialSchedule();
  return { success: true, followUpId: followUp.id, taskId };
}

export async function rescheduleCommercialActivity(data: {
  followUpId: string;
  scheduledAt: string;
}) {
  const user = await requireAuth();
  const followUp = await assertFollowUpAccess(user, data.followUpId);
  if (followUp.status !== FollowUpStatus.SCHEDULED) {
    throw new Error("Cet appel n'est plus programmé.");
  }
  await assertCanAddToFollowUp({ prospectId: followUp.prospectId, clientId: followUp.clientId });
  const { parsed: scheduledAt } = parseAlgiersDateTime(data.scheduledAt);
  await prisma.followUp.update({
    where: { id: followUp.id },
    data: { scheduledAt, status: FollowUpStatus.SCHEDULED },
  });
  revalidateCommercialSchedule();
  return { success: true };
}

export async function completeCommercialActivity(data: {
  followUpId: string;
  result: CallResult | string;
  comment?: string;
}) {
  const user = await requireAuth();
  const followUp = await assertFollowUpAccess(user, data.followUpId);
  if (followUp.status !== FollowUpStatus.SCHEDULED) {
    throw new Error("Cet appel a déjà été traité.");
  }
  const allowed: CallResult[] = [
    CallResult.NO_ANSWER,
    CallResult.UNREACHABLE,
    CallResult.INTERESTED,
    CallResult.NOT_INTERESTED,
    CallResult.CALLBACK_REQUESTED,
    CallResult.APPOINTMENT_BOOKED,
  ];
  if (!allowed.includes(data.result as CallResult)) {
    throw new Error("Résultat d'appel invalide.");
  }
  await logFollowUpCallAction({
    followUpId: data.followUpId,
    result: data.result as CallResult,
    comment: data.comment,
  });
  revalidatePath("/relances");
  return { success: true };
}

export async function addCommercialRemark(data: {
  prospectId?: string;
  clientId?: string;
  text: string;
}) {
  const user = await requireAuth();
  const text = data.text.trim();
  if (!text) throw new Error("Écrivez une remarque.");
  await assertContactAccess(user, data.prospectId, data.clientId);

  if (data.prospectId) {
    const prospect = await prisma.prospect.findUnique({
      where: { id: data.prospectId },
      select: { notes: true },
    });
    if (!prospect) throw new Error("Prospect introuvable.");
    await prisma.prospect.update({
      where: { id: data.prospectId },
      data: { notes: appendRemarkToNotes(prospect.notes, text, user.name) },
    });
  } else if (data.clientId) {
    const client = await prisma.client.findUnique({
      where: { id: data.clientId },
      select: { notes: true },
    });
    if (!client) throw new Error("Client introuvable.");
    await prisma.client.update({
      where: { id: data.clientId },
      data: { notes: appendRemarkToNotes(client.notes, text, user.name) },
    });
  }

  revalidatePath("/relances");
  revalidatePath("/prospection");
  revalidatePath("/relances");
  revalidatePath("/clients");
  return { success: true };
}
