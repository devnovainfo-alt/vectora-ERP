"use server";

import { prisma } from "@/lib/prisma";
import { taskAssignedTo } from "@/lib/taskAssignees";
import { requireAuth } from "@/lib/auth";
import { CallResult, FollowUpStatus } from "@prisma/client";
import { revalidatePath } from "next/cache";
import { appendRemarkToNotes, parseRemarks } from "@/lib/remarks";
import { logFollowUpCallAction } from "@/actions/followups";
import { assertCanAddToFollowUp, closeNotInterestedFollowUps } from "@/lib/close-not-interested-followups";
import { isProspectNotInterested } from "@/lib/followup-eligibility";
import { keepNextScheduledFollowUp } from "@/lib/next-followup";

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
  return parsed;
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
        project: { select: { client: { select: { companyName: true } } } },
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
      clientName: task.project.client?.companyName || "",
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
  const scheduledAt = parseAlgiersDateTime(data.scheduledAt);

  const label = data.kind === "CALL" ? "Appel programmé" : "Relance programmée";
  const followUp = await prisma.followUp.create({
    data: {
      prospectId: data.prospectId || null,
      clientId: data.clientId || null,
      userId: user.id,
      stepNumber: 1,
      sourceType: data.kind === "CALL" ? "COMMERCIAL_CALL" : "COMMERCIAL_RELANCE",
      delayLabel: label,
      scheduledAt,
      status: FollowUpStatus.SCHEDULED,
      notes: data.notes?.trim() || label,
    },
  });

  revalidatePath("/production-commerciale");
  revalidatePath("/relances");
  revalidatePath("/calendrier-commercial");
  return { success: true, followUpId: followUp.id };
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
  const scheduledAt = parseAlgiersDateTime(data.scheduledAt);
  await prisma.followUp.update({
    where: { id: followUp.id },
    data: { scheduledAt, status: FollowUpStatus.SCHEDULED },
  });
  revalidatePath("/production-commerciale");
  revalidatePath("/relances");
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
  revalidatePath("/production-commerciale");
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

  revalidatePath("/production-commerciale");
  revalidatePath("/prospection");
  revalidatePath("/relances");
  revalidatePath("/clients");
  return { success: true };
}
