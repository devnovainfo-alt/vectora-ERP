"use server";

import { prisma } from "@/lib/prisma";
import { requireAuth } from "@/lib/auth";
import { createAuditLog } from "@/lib/audit";
import { FollowUpStatus, ProspectStatus, CallResult, AppointmentType, AppointmentStatus } from "@prisma/client";
import { revalidatePath } from "next/cache";
import { autoSyncFollowUpsInternal } from "@/actions/prospects";
import { syncPostAppointmentFollowUpsInternal } from "@/actions/appointments";
import { isRdvFollowUp, nextRdvFollowUpStep } from "@/lib/followups-rdv";
import { keepNextScheduledFollowUp } from "@/lib/next-followup";
import type { RelancesPageData } from "@/lib/relances-page-data";
import { appendRemarkToNotes, mergeLegacyFieldsIntoRemarks, preserveNoteMetadata } from "@/lib/remarks";
import { isProspectNotInterested } from "@/lib/followup-eligibility";
import {
  assertCanAddToFollowUp,
  closeScheduledFollowUpsForContact,
} from "@/lib/close-not-interested-followups";

async function notesWithRemark(currentNotes: string | null | undefined, currentResponse: string | null | undefined, texts: Array<string | null | undefined>, by?: string | null) {
  let notes = mergeLegacyFieldsIntoRemarks(currentNotes, currentResponse);
  for (const text of texts) {
    if (text?.trim()) notes = appendRemarkToNotes(notes, text.trim(), by);
  }
  return notes || null;
}

async function appendClientRemark(clientId: string | null | undefined, texts: Array<string | null | undefined>, by?: string | null) {
  if (!clientId) return;
  const client = await prisma.client.findUnique({
    where: { id: clientId },
    select: { notes: true },
  });
  let notes = client?.notes || "";
  for (const text of texts) {
    if (text?.trim()) notes = appendRemarkToNotes(notes, text.trim(), by);
  }
  await prisma.client.update({
    where: { id: clientId },
    data: { notes: notes || null },
  });
}

const FOLLOW_UP_LIST_SELECT = {
  id: true,
  prospectId: true,
  clientId: true,
  appointmentId: true,
  userId: true,
  stepNumber: true,
  sourceType: true,
  delayLabel: true,
  scheduledAt: true,
  status: true,
  notes: true,
  completedAt: true,
} as const;

const RELANCE_PROSPECT_SELECT = {
  id: true,
  companyName: true,
  contactName: true,
  phone: true,
  sector: true,
  wilaya: true,
  address: true,
  notes: true,
  response: true,
  rawState: true,
  callStatus: true,
  status: true,
} as const;

async function findManyByIds<T>(ids: string[], chunkSize: number, load: (chunk: string[]) => Promise<T[]>) {
  if (ids.length === 0) return [] as T[];
  if (ids.length <= chunkSize) return load(ids);
  const chunks: string[][] = [];
  for (let index = 0; index < ids.length; index += chunkSize) chunks.push(ids.slice(index, index + chunkSize));
  return (await Promise.all(chunks.map((chunk) => load(chunk)))).flat();
}

async function loadRelancesRelations(followUps: Array<{
  prospectId: string | null;
  clientId: string | null;
  appointmentId: string | null;
  userId: string;
}>) {
  const prospectIds = [...new Set(followUps.map((followUp) => followUp.prospectId).filter((id): id is string => Boolean(id)))];
  const clientIds = [...new Set(followUps.map((followUp) => followUp.clientId).filter((id): id is string => Boolean(id)))];
  const appointmentIds = [...new Set(followUps.map((followUp) => followUp.appointmentId).filter((id): id is string => Boolean(id)))];
  const userIds = [...new Set(followUps.map((followUp) => followUp.userId).filter(Boolean))];

  const [prospects, clients, appointments, users] = await Promise.all([
    findManyByIds(prospectIds, 250, (chunk) =>
      prisma.prospect.findMany({
        where: { id: { in: chunk } },
        select: RELANCE_PROSPECT_SELECT,
      })
    ),
    findManyByIds(clientIds, 250, (chunk) =>
      prisma.client.findMany({
        where: { id: { in: chunk } },
        select: {
          id: true,
          companyName: true,
          contactName: true,
          phone: true,
          sector: true,
          wilaya: true,
          address: true,
          notes: true,
          status: true,
        },
      })
    ),
    findManyByIds(appointmentIds, 250, (chunk) =>
      prisma.appointment.findMany({
        where: { id: { in: chunk } },
        select: {
          id: true,
          title: true,
          type: true,
          status: true,
          startTime: true,
          location: true,
        },
      })
    ),
    findManyByIds(userIds, 250, (chunk) =>
      prisma.user.findMany({
        where: { id: { in: chunk } },
        select: { id: true, name: true },
      })
    ),
  ]);

  return {
    prospects,
    clients,
    appointments,
    users,
  } as Pick<RelancesPageData, "prospects" | "clients" | "appointments" | "users">;
}

function assembleRelancesPageData(
  followUps: RelancesPageData["followUps"],
  relations: Pick<RelancesPageData, "prospects" | "clients" | "appointments" | "users">
): RelancesPageData {
  const prospectById = new Map(relations.prospects.map((prospect) => [prospect.id, prospect]));
  const visibleFollowUps = followUps.filter((followUp) => {
    if (followUp.status !== FollowUpStatus.SCHEDULED) return true;
    const prospect = followUp.prospectId ? prospectById.get(followUp.prospectId) : null;
    if (prospect && isProspectNotInterested(prospect)) return false;
    return true;
  });
  const keptFollowUps = keepNextScheduledFollowUp(visibleFollowUps);
  const keptProspectIds = new Set(keptFollowUps.map((followUp) => followUp.prospectId).filter((id): id is string => Boolean(id)));
  const keptClientIds = new Set(keptFollowUps.map((followUp) => followUp.clientId).filter((id): id is string => Boolean(id)));
  const keptAppointmentIds = new Set(keptFollowUps.map((followUp) => followUp.appointmentId).filter((id): id is string => Boolean(id)));
  const keptUserIds = new Set(keptFollowUps.map((followUp) => followUp.userId));

  return {
    followUps: keptFollowUps,
    prospects: relations.prospects.filter((prospect) => keptProspectIds.has(prospect.id)),
    clients: relations.clients.filter((client) => keptClientIds.has(client.id)),
    appointments: relations.appointments.filter((appointment) => keptAppointmentIds.has(appointment.id)),
    users: relations.users.filter((user) => keptUserIds.has(user.id)),
  };
}

async function loadRelancesPageData(whereClause: Record<string, unknown>): Promise<RelancesPageData> {
  const followUps = await prisma.followUp.findMany({
    where: whereClause,
    select: FOLLOW_UP_LIST_SELECT,
    orderBy: { scheduledAt: "asc" },
  });
  const relations = await loadRelancesRelations(followUps);
  return assembleRelancesPageData(followUps, relations);
}

async function refreshChangedRelances(
  current: RelancesPageData,
  whereClause: Record<string, unknown>,
  changedProspectIds: string[],
  changedClientIds: string[],
  changedAppointmentIds: string[]
): Promise<RelancesPageData> {
  const prospectIds = [...new Set(changedProspectIds)];
  const clientIds = [...new Set(changedClientIds)];
  const appointmentIds = [...new Set(changedAppointmentIds)];
  if (prospectIds.length === 0 && clientIds.length === 0 && appointmentIds.length === 0) return current;

  const changedFollowUps = await prisma.followUp.findMany({
    where: {
      ...whereClause,
      OR: [
        ...(prospectIds.length ? [{ prospectId: { in: prospectIds } }] : []),
        ...(clientIds.length ? [{ clientId: { in: clientIds } }] : []),
        ...(appointmentIds.length ? [{ appointmentId: { in: appointmentIds } }] : []),
      ],
    },
    select: FOLLOW_UP_LIST_SELECT,
    orderBy: { scheduledAt: "asc" },
  });

  const prospectSet = new Set(prospectIds);
  const clientSet = new Set(clientIds);
  const appointmentSet = new Set(appointmentIds);
  const untouched = current.followUps.filter((followUp) => {
    if (followUp.prospectId && prospectSet.has(followUp.prospectId)) return false;
    if (followUp.clientId && clientSet.has(followUp.clientId)) return false;
    if (followUp.appointmentId && appointmentSet.has(followUp.appointmentId)) return false;
    return true;
  });

  const mergedFollowUps = [...untouched, ...changedFollowUps].sort(
    (left, right) => new Date(left.scheduledAt).getTime() - new Date(right.scheduledAt).getTime()
  );
  const missingProspectIds = prospectIds.filter((id) => !current.prospects.some((prospect) => prospect.id === id));
  const missingClientIds = clientIds.filter((id) => !current.clients.some((client) => client.id === id));
  const missingAppointmentIds = [
    ...new Set(changedFollowUps.map((followUp) => followUp.appointmentId).filter((id): id is string => Boolean(id))),
  ].filter((id) => !current.appointments.some((appointment) => appointment.id === id));
  const missingUserIds = [
    ...new Set(changedFollowUps.map((followUp) => followUp.userId).filter(Boolean)),
  ].filter((id) => !current.users.some((user) => user.id === id));

  const extra = await loadRelancesRelations(
    changedFollowUps.length
      ? changedFollowUps
      : [
          ...missingProspectIds.map((prospectId) => ({ prospectId, clientId: null, appointmentId: null, userId: "" })),
          ...missingClientIds.map((clientId) => ({ prospectId: null, clientId, appointmentId: null, userId: "" })),
        ]
  );

  return assembleRelancesPageData(mergedFollowUps, {
    prospects: [...current.prospects, ...extra.prospects.filter((prospect) => !current.prospects.some((row) => row.id === prospect.id))],
    clients: [...current.clients, ...extra.clients.filter((client) => !current.clients.some((row) => row.id === client.id))],
    appointments: [
      ...current.appointments,
      ...extra.appointments.filter((appointment) => !current.appointments.some((row) => row.id === appointment.id)),
    ],
    users: [...current.users, ...extra.users.filter((user) => !current.users.some((row) => row.id === user.id))],
  });
}

export async function getFollowUps(params: { status?: FollowUpStatus; userId?: string } = {}) {
  const user = await requireAuth();
  const isPrivileged = ["ADMIN", "SALES_DIRECTOR"].includes(user.role);

  const whereClause: Record<string, unknown> = {};
  if (!isPrivileged) {
    whereClause.userId = user.id;
  } else if (params.userId) {
    whereClause.userId = params.userId;
  }

  if (params.status) {
    whereClause.status = params.status;
  }

  const listingPromise = loadRelancesPageData(whereClause);
  let syncFailed = false;
  const syncPromise = Promise.all([
    autoSyncFollowUpsInternal(user.id),
    syncPostAppointmentFollowUpsInternal(user.id),
  ]).catch((syncErr) => {
    syncFailed = true;
    console.error("Auto-sync follow-ups error in getFollowUps:", syncErr);
    return [
      { synced: 0, cancelled: 0, failed: true, changedProspectIds: [] as string[], changedClientIds: [] as string[] },
      { synced: 0, failed: true, changedAppointmentIds: [] as string[], changedProspectIds: [] as string[], changedClientIds: [] as string[] },
    ] as const;
  });

  const [listed, [prospectSync, appointmentSync]] = await Promise.all([listingPromise, syncPromise]);
  if (syncFailed || prospectSync.failed || appointmentSync.failed) return loadRelancesPageData(whereClause);

  return refreshChangedRelances(
    listed,
    whereClause,
    [...prospectSync.changedProspectIds, ...appointmentSync.changedProspectIds],
    [...prospectSync.changedClientIds, ...appointmentSync.changedClientIds],
    appointmentSync.changedAppointmentIds
  );
}

async function findOtherScheduledFollowUp(followUp: {
  id: string;
  prospectId: string | null;
  clientId: string | null;
}) {
  return prisma.followUp.findFirst({
    where: {
      status: FollowUpStatus.SCHEDULED,
      id: { not: followUp.id },
      ...(followUp.prospectId
        ? { prospectId: followUp.prospectId }
        : { clientId: followUp.clientId }),
    },
    orderBy: [{ scheduledAt: "asc" }, { stepNumber: "asc" }],
  });
}

async function closeOtherScheduledFollowUps(
  followUp: { id: string; prospectId: string | null; clientId: string | null },
  notes: string
) {
  await prisma.followUp.updateMany({
    where: {
      status: FollowUpStatus.SCHEDULED,
      id: { not: followUp.id },
      ...(followUp.prospectId
        ? { prospectId: followUp.prospectId }
        : { clientId: followUp.clientId }),
    },
    data: {
      status: FollowUpStatus.LOST,
      notes,
    },
  });
}

async function scheduleNextRdvFollowUp(
  followUp: {
    id: string;
    prospectId: string | null;
    clientId: string | null;
    appointmentId: string | null;
    userId: string | null;
    stepNumber: number;
    sourceType: string | null;
    notes: string | null;
  },
  userId: string
) {
  if (!isRdvFollowUp(followUp) || followUp.stepNumber >= 3 || !followUp.appointmentId) {
    return null;
  }

  const existing = await findOtherScheduledFollowUp(followUp);
  if (existing) return existing;

  const appointment = await prisma.appointment.findUnique({
    where: { id: followUp.appointmentId },
    select: { startTime: true, status: true },
  });
  if (!appointment) return null;

  const cancelled =
    followUp.sourceType === "RDV_CANCELLED" ||
    appointment.status === AppointmentStatus.CANCELLED;
  const remark = (followUp.notes || "").replace(/^\[[^\]]+\]\s*/, "");
  const nextStep = nextRdvFollowUpStep(
    cancelled ? "CANCELLED" : "COMPLETED",
    followUp.stepNumber,
    appointment.startTime,
    remark
  );
  if (!nextStep) return null;

  return prisma.followUp.create({
    data: {
      prospectId: followUp.prospectId,
      clientId: followUp.clientId,
      appointmentId: followUp.appointmentId,
      userId: followUp.userId || userId,
      stepNumber: nextStep.stepNumber,
      sourceType: nextStep.sourceType,
      delayLabel: nextStep.delayLabel,
      scheduledAt: nextStep.scheduledAt,
      status: FollowUpStatus.SCHEDULED,
      notes: nextStep.notes,
    },
  });
}

async function resolveNextFollowUp(
  followUp: {
    id: string;
    prospectId: string | null;
    clientId: string | null;
    appointmentId: string | null;
    userId: string | null;
    stepNumber: number;
    sourceType: string | null;
    notes: string | null;
  },
  userId: string,
  createFallback: () => Promise<any>
) {
  const existing = await findOtherScheduledFollowUp(followUp);
  if (existing) return existing;

  const rdvNext = await scheduleNextRdvFollowUp(followUp, userId);
  if (rdvNext) return rdvNext;

  return createFallback();
}

export async function updateFollowUpStatus(
  id: string,
  status: FollowUpStatus,
  notes?: string
) {
  const user = await requireAuth();

  const updated = await prisma.followUp.update({
    where: { id },
    data: {
      status,
      notes: notes !== undefined ? notes : undefined,
      completedAt: status === FollowUpStatus.COMPLETED ? new Date() : undefined,
    },
  });

  await createAuditLog({
    userId: user.id,
    action: "UPDATE_FOLLOWUP_STATUS",
    module: "FOLLOWUPS",
    entityId: id,
    details: { status, notes },
  });

  revalidatePath("/relances");
  revalidatePath("/prospection");
  revalidatePath("/dashboard");
  return { success: true, followUp: updated };
}

export async function createManualFollowUp(data: {
  prospectId: string;
  stepNumber: number;
  scheduledAt: string;
  notes?: string;
}) {
  const user = await requireAuth();
  await assertCanAddToFollowUp({ prospectId: data.prospectId });

  const created = await prisma.followUp.create({
    data: {
      prospectId: data.prospectId,
      userId: user.id,
      stepNumber: data.stepNumber,
      scheduledAt: new Date(data.scheduledAt),
      status: FollowUpStatus.SCHEDULED,
      notes: data.notes?.trim() || null,
    },
  });

  revalidatePath("/relances");
  revalidatePath("/prospection");
  return { success: true, followUp: created };
}

function parseRescheduleDate(rawDateStr: string): Date {
  const trimmed = rawDateStr.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    const [y, m, d] = trimmed.split("-").map(Number);
    return new Date(y, m - 1, d, 10, 0, 0);
  }
  const parsed = new Date(trimmed);
  if (parsed.getHours() === 0 && parsed.getMinutes() === 0) {
    parsed.setHours(10, 0, 0, 0);
  }
  return parsed;
}

async function applyProspectRescheduleSideEffects(params: {
  prospectId: string;
  userId: string;
  followUpId: string;
  newDate: Date;
  rawScheduledAt: string;
  updatedNotes: string | null;
}) {
  const {
    prospectId,
    userId,
    followUpId,
    newDate,
    rawScheduledAt,
    updatedNotes,
  } = params;

  const currentProspect = await prisma.prospect.findUnique({
    where: { id: prospectId },
    select: { notes: true, response: true },
  });
  await prisma.prospect.update({
    where: { id: prospectId },
    data: {
      rawState: "A RAPPELER",
      callStatus: "A RAPPELER",
      response: null,
      notes: await notesWithRemark(
        currentProspect?.notes,
        currentProspect?.response,
        [`Reporté au ${newDate.toLocaleDateString("fr-FR")}`, updatedNotes]
      ),
    },
  });

  try {
    await prisma.call.create({
      data: {
        prospectId,
        userId,
        result: CallResult.CALLBACK_REQUESTED,
        comment: `Relance reportée au ${newDate.toLocaleDateString("fr-FR")} : ${updatedNotes || ""}`,
        durationSeconds: 60,
        calledAt: new Date(),
      },
    });
  } catch (e) {
    console.warn("Call log creation skipped:", e);
  }

  await createAuditLog({
    userId,
    action: "RESCHEDULE_FOLLOWUP",
    module: "FOLLOWUPS",
    entityId: followUpId,
    details: { newScheduledAt: rawScheduledAt, notes: updatedNotes },
  });

  revalidatePath("/relances");
  revalidatePath("/prospection");
  revalidatePath("/rendez-vous");
  revalidatePath("/appels");
  revalidatePath("/dashboard");
}

export async function rescheduleFollowUpAction(data: {
  followUpId: string;
  scheduledAt: string;
  notes?: string;
}) {
  const user = await requireAuth();

  const current = await prisma.followUp.findUnique({
    where: { id: data.followUpId },
    include: { prospect: true, client: true },
  });

  if (!current) {
    throw new Error("Relance introuvable.");
  }

  const newDate = parseRescheduleDate(data.scheduledAt);
  const updatedNotes = data.notes?.trim() ? data.notes.trim() : current.notes;

  const updated = await prisma.followUp.update({
    where: { id: data.followUpId },
    data: {
      scheduledAt: newDate,
      status: FollowUpStatus.SCHEDULED,
      notes: updatedNotes,
    },
  });

  if (current.prospectId && current.prospect) {
    await applyProspectRescheduleSideEffects({
      prospectId: current.prospectId,
      userId: user.id,
      followUpId: current.id,
      newDate,
      rawScheduledAt: data.scheduledAt,
      updatedNotes,
    });
  } else if (current.clientId) {
    await appendClientRemark(current.clientId, [
      `Reporté au ${newDate.toLocaleDateString("fr-FR")}`,
      updatedNotes,
    ]);
    await createAuditLog({
      userId: user.id,
      action: "RESCHEDULE_FOLLOWUP",
      module: "FOLLOWUPS",
      entityId: current.id,
      details: { newScheduledAt: data.scheduledAt, notes: updatedNotes },
    });
    revalidatePath("/relances");
    revalidatePath("/prospection");
    revalidatePath("/rendez-vous");
    revalidatePath("/appels");
    revalidatePath("/dashboard");
  }

  return { success: true, followUp: updated };
}

export async function rescheduleProspectFollowUpAction(data: {
  prospectId: string;
  followUpId?: string | null;
  scheduledAt: string;
  notes?: string;
}) {
  const user = await requireAuth();

  const prospect = await prisma.prospect.findUnique({
    where: { id: data.prospectId },
  });

  if (!prospect) {
    throw new Error("Prospect introuvable.");
  }
  await assertCanAddToFollowUp({ prospectId: prospect.id });

  const existingFollowUp = data.followUpId
    ? await prisma.followUp.findUnique({ where: { id: data.followUpId } })
    : await prisma.followUp.findFirst({
        where: { prospectId: prospect.id, status: FollowUpStatus.SCHEDULED },
        orderBy: [{ scheduledAt: "asc" }, { stepNumber: "asc" }],
      });

  const newDate = parseRescheduleDate(data.scheduledAt);
  const updatedNotes = data.notes?.trim()
    ? data.notes.trim()
    : existingFollowUp?.notes || prospect.notes || `Relance reportée au ${newDate.toLocaleDateString("fr-FR")}`;

  const followUp = existingFollowUp
    ? await prisma.followUp.update({
        where: { id: existingFollowUp.id },
        data: {
          scheduledAt: newDate,
          status: FollowUpStatus.SCHEDULED,
          notes: updatedNotes,
        },
      })
    : await prisma.followUp.create({
        data: {
          prospectId: prospect.id,
          userId: prospect.assignedToId || user.id,
          stepNumber: 1,
          scheduledAt: newDate,
          status: FollowUpStatus.SCHEDULED,
          notes: updatedNotes,
        },
      });

  await applyProspectRescheduleSideEffects({
    prospectId: prospect.id,
    userId: user.id,
    followUpId: followUp.id,
    newDate,
    rawScheduledAt: data.scheduledAt,
    updatedNotes,
  });

  return { success: true, followUp };
}

export async function processFollowUpAction(data: {
  followUpId: string;
  decision: "NOT_INTERESTED" | "INTERESTED" | "RETRY" | "RETRY_15";
  notes?: string;
}) {
  const user = await requireAuth();

  const currentFollowUp = await prisma.followUp.findUnique({
    where: { id: data.followUpId },
    include: {
      prospect: true,
      client: true,
    },
  });

  if (!currentFollowUp) {
    throw new Error("Relance introuvable.");
  }

  const now = new Date();
  let nextFollowUp: any = null;

  if (data.decision === "NOT_INTERESTED") {
    // 1. PAS INTÉRESSÉ
    await prisma.followUp.update({
      where: { id: currentFollowUp.id },
      data: {
        status: FollowUpStatus.LOST,
        completedAt: now,
        notes: data.notes?.trim() || "Prospect non intéressé lors de la relance",
      },
    });

    if (currentFollowUp.prospectId) {
      const currentProspect = await prisma.prospect.findUnique({
        where: { id: currentFollowUp.prospectId },
        select: { notes: true, response: true },
      });
      await prisma.prospect.update({
        where: { id: currentFollowUp.prospectId },
        data: {
          status: ProspectStatus.NOT_INTERESTED,
          rawState: "PAS INTERESSE",
          callStatus: "EFFECTUE",
          response: null,
          notes: await notesWithRemark(
            currentProspect?.notes,
            currentProspect?.response,
            ["Pas intéressé (Relance)", data.notes]
          ),
          prospectionDate: new Date(),
        },
      });

      try {
        await prisma.call.create({
          data: {
            prospectId: currentFollowUp.prospectId,
            userId: user.id,
            result: CallResult.NOT_INTERESTED,
            comment: data.notes?.trim() || "Relance commerciale : Pas intéressé",
            durationSeconds: 60,
            calledAt: now,
          },
        });
      } catch (e) {
        console.warn("Call log creation skipped:", e);
      }

      // Annuler les éventuels RDV de relance téléphoniques futurs pour ce prospect
      try {
        await prisma.appointment.updateMany({
          where: {
            prospectId: currentFollowUp.prospectId,
            status: AppointmentStatus.SCHEDULED,
            type: AppointmentType.PHONE,
          },
          data: {
            status: AppointmentStatus.CANCELLED,
            notes: "Annulé suite à refus lors de la relance (Pas intéressé)",
          },
        });
      } catch (e) {
        console.warn("Appointment cancellation skipped:", e);
      }
      await closeScheduledFollowUpsForContact({
        prospectId: currentFollowUp.prospectId,
        exceptFollowUpId: currentFollowUp.id,
      });
    } else if (currentFollowUp.clientId) {
      await appendClientRemark(currentFollowUp.clientId, ["Pas intéressé (Relance)", data.notes]);
      try {
        await prisma.call.create({
          data: {
            clientId: currentFollowUp.clientId,
            userId: user.id,
            result: CallResult.NOT_INTERESTED,
            comment: data.notes?.trim() || "Relance commerciale : Pas intéressé",
            durationSeconds: 60,
            calledAt: now,
          },
        });
      } catch (e) {
        console.warn("Client call log creation skipped:", e);
      }
      await closeScheduledFollowUpsForContact({
        clientId: currentFollowUp.clientId,
        exceptFollowUpId: currentFollowUp.id,
      });
    }

    await closeOtherScheduledFollowUps(
      currentFollowUp,
      "Relance clôturée : contact marqué comme non intéressé"
    );

    await createAuditLog({
      userId: user.id,
      action: "PROCESS_FOLLOWUP_NOT_INTERESTED",
      module: "FOLLOWUPS",
      entityId: currentFollowUp.id,
      details: { decision: data.decision, prospectId: currentFollowUp.prospectId },
    });
  } else if (data.decision === "INTERESTED") {
    // 2. INTÉRESSÉ -> PROGRAMMER AUTOMATIQUEMENT APRÈS 3 JOURS DANS LE CALENDRIER
    await prisma.followUp.update({
      where: { id: currentFollowUp.id },
      data: {
        status: FollowUpStatus.COMPLETED,
        completedAt: now,
        notes: data.notes?.trim() || "Prospect intéressé lors de la relance (Nouvelle relance programmée à J+3)",
      },
    });

    if (currentFollowUp.prospectId) {
      const currentProspect = await prisma.prospect.findUnique({
        where: { id: currentFollowUp.prospectId },
        select: { notes: true, response: true },
      });
      await prisma.prospect.update({
        where: { id: currentFollowUp.prospectId },
        data: {
          status: ProspectStatus.INTERESTED,
          rawState: "INTERESSE",
          callStatus: "EFFECTUE",
          response: null,
          notes: await notesWithRemark(
            currentProspect?.notes,
            currentProspect?.response,
            ["Intéressé (Relance J+3)", data.notes]
          ),
          prospectionDate: new Date(),
        },
      });

      try {
        await prisma.call.create({
          data: {
            prospectId: currentFollowUp.prospectId,
            userId: user.id,
            result: CallResult.INTERESTED,
            comment: data.notes?.trim() || "Relance : Intéressé (Nouvelle relance J+3 programmée)",
            durationSeconds: 120,
            calledAt: now,
          },
        });
      } catch (e) {
        console.warn("Call log creation skipped:", e);
      }

      // Programmer uniquement la prochaine relance
      const scheduledIn3Days = new Date(Date.now() + 3 * 24 * 60 * 60 * 1000);
      scheduledIn3Days.setHours(10, 0, 0, 0);

      nextFollowUp = await resolveNextFollowUp(currentFollowUp, user.id, () =>
        prisma.followUp.create({
          data: {
            prospectId: currentFollowUp.prospectId,
            clientId: currentFollowUp.clientId,
            appointmentId: currentFollowUp.appointmentId,
            sourceType: currentFollowUp.sourceType,
            userId: currentFollowUp.userId || user.id,
            stepNumber: currentFollowUp.stepNumber + 1,
            scheduledAt: scheduledIn3Days,
            status: FollowUpStatus.SCHEDULED,
            notes: "Relance automatique programmée suite à intérêt (J+3)",
          },
        })
      );
    } else if (currentFollowUp.clientId) {
      await appendClientRemark(currentFollowUp.clientId, ["Intéressé (Relance J+3)", data.notes]);
    }

    await createAuditLog({
      userId: user.id,
      action: "PROCESS_FOLLOWUP_INTERESTED",
      module: "FOLLOWUPS",
      entityId: currentFollowUp.id,
      details: { decision: data.decision, prospectId: currentFollowUp.prospectId },
    });
  } else if (data.decision === "RETRY" || data.decision === "RETRY_15") {
    // 3. À RELANCER -> Détecter si relance après 7 jours pour reporter à J+15
    const is15Days =
      data.decision === "RETRY_15" ||
      currentFollowUp.stepNumber >= 2 ||
      Boolean(
        currentFollowUp.notes &&
          (currentFollowUp.notes.includes("+7j") ||
            currentFollowUp.notes.includes("J+7") ||
            currentFollowUp.notes.includes("7 jours") ||
            currentFollowUp.notes.includes("7j"))
      );

    const delayDays = is15Days ? 15 : 7;
    const delayLabel = is15Days ? "J+15" : "J+7";

    await prisma.followUp.update({
      where: { id: currentFollowUp.id },
      data: {
        status: FollowUpStatus.COMPLETED,
        completedAt: now,
        notes:
          data.notes?.trim() ||
          `Prospect à relancer (Nouvelle relance programmée à ${delayLabel})`,
      },
    });

    if (currentFollowUp.prospectId) {
      const currentProspect = await prisma.prospect.findUnique({
        where: { id: currentFollowUp.prospectId },
        select: { notes: true, response: true },
      });
      await prisma.prospect.update({
        where: { id: currentFollowUp.prospectId },
        data: {
          rawState: "A RAPPELER",
          callStatus: "A RAPPELER",
          response: null,
          notes: await notesWithRemark(
            currentProspect?.notes,
            currentProspect?.response,
            [`À relancer (${delayLabel})`, data.notes]
          ),
          prospectionDate: new Date(),
        },
      });

      try {
        await prisma.call.create({
          data: {
            prospectId: currentFollowUp.prospectId,
            userId: user.id,
            result: CallResult.CALLBACK_REQUESTED,
            comment:
              data.notes?.trim() ||
              `Relance : À relancer (Nouvelle relance ${delayLabel} programmée)`,
            durationSeconds: 90,
            calledAt: now,
          },
        });
      } catch (e) {
        console.warn("Call log creation skipped:", e);
      }

      // Programmer uniquement la prochaine relance
      const scheduledDate = new Date(Date.now() + delayDays * 24 * 60 * 60 * 1000);
      scheduledDate.setHours(10, 0, 0, 0);

      nextFollowUp = await resolveNextFollowUp(currentFollowUp, user.id, () =>
        prisma.followUp.create({
          data: {
            prospectId: currentFollowUp.prospectId,
            clientId: currentFollowUp.clientId,
            appointmentId: currentFollowUp.appointmentId,
            sourceType: currentFollowUp.sourceType,
            userId: currentFollowUp.userId || user.id,
            stepNumber: currentFollowUp.stepNumber + 1,
            scheduledAt: scheduledDate,
            status: FollowUpStatus.SCHEDULED,
            notes: `Relance automatique reportée à ${delayLabel}`,
          },
        })
      );
    } else if (currentFollowUp.clientId) {
      await appendClientRemark(currentFollowUp.clientId, [`À relancer (${delayLabel})`, data.notes]);
    }

    await createAuditLog({
      userId: user.id,
      action: is15Days ? "PROCESS_FOLLOWUP_RETRY_15" : "PROCESS_FOLLOWUP_RETRY",
      module: "FOLLOWUPS",
      entityId: currentFollowUp.id,
      details: {
        decision: data.decision,
        delayDays,
        prospectId: currentFollowUp.prospectId,
      },
    });
  }

  revalidatePath("/rendez-vous");
  revalidatePath("/relances");
  revalidatePath("/prospection");
  revalidatePath("/appels");
  revalidatePath("/dashboard");

  return {
    success: true,
    nextFollowUp,
    message:
      data.decision === "NOT_INTERESTED"
        ? "Relance clôturée : Prospect marqué comme non intéressé."
        : data.decision === "INTERESTED"
        ? "Prospect intéressé ! Nouvelle relance programmée à J+3."
        : data.decision === "RETRY_15" || currentFollowUp.stepNumber >= 2
        ? "Relance programmée à J+15."
        : "Relance programmée à J+7.",
  };
}

/**
 * Enregistre un appel (+ APPEL) directement depuis une relance
 * et l'ajoute automatiquement dans la section /appels (Call + Prospect appelé)
 */
export async function logFollowUpCallAction(data: {
  followUpId: string;
  result: CallResult;
  comment?: string;
  durationSeconds?: number;
}) {
  const user = await requireAuth();

  const followUp = await prisma.followUp.findUnique({
    where: { id: data.followUpId },
    include: { prospect: true, client: true },
  });

  if (!followUp || (!followUp.prospectId && !followUp.clientId)) {
    throw new Error("Relance ou contact introuvable.");
  }

  const now = new Date();
  const prospectId = followUp.prospectId;
  const clientId = followUp.clientId;
  const rdvMode = isRdvFollowUp(followUp);

  // 1. Enregistrer dans la table Call (historique des appels)
  const call = await prisma.call.create({
    data: {
      prospectId: prospectId || null,
      clientId: clientId || null,
      userId: user.id,
      result: data.result,
      comment: data.comment?.trim() || `Appel de relance (Étape ${followUp.stepNumber})`,
      durationSeconds: data.durationSeconds || 60,
      calledAt: now,
    },
  });

  // 2. Mettre à jour le prospect s'il s'agit d'un prospect
  if (prospectId && followUp.prospect) {
    let newStatus: ProspectStatus | null = null;
    let callStatus = "EFFECTUE";

    if (data.result === CallResult.INTERESTED) {
      newStatus = ProspectStatus.INTERESTED;
      callStatus = "EFFECTUE";
    } else if (data.result === CallResult.NOT_INTERESTED) {
      newStatus = ProspectStatus.NOT_INTERESTED;
      callStatus = "EFFECTUE";
    } else if (data.result === CallResult.NO_ANSWER) {
      newStatus = ProspectStatus.CONTACTED;
      callStatus = "PAS DE REPONSE";
    } else if (data.result === CallResult.UNREACHABLE) {
      newStatus = ProspectStatus.CONTACTED;
      callStatus = "INJOIGNABLE";
    } else if (data.result === CallResult.CALLBACK_REQUESTED) {
      newStatus = ProspectStatus.CONTACTED;
      callStatus = "A RAPPELER";
    } else if (data.result === CallResult.APPOINTMENT_BOOKED) {
      newStatus = ProspectStatus.MEETING_SCHEDULED;
      callStatus = "EFFECTUE";
    }

    const isConverted = followUp.prospect.status === ProspectStatus.CONVERTED;
    const updateData: any = {
      callStatus,
      prospectionDate: now,
      assignedToId: followUp.userId || user.id,
    };
    if (data.result === CallResult.NOT_INTERESTED && !isConverted) {
      updateData.rawState = "PAS INTERESSE";
    } else if (!isConverted && !rdvMode) {
      updateData.rawState = "TRANSFERE_APPELS";
      updateData.source = "APPELS";
    }
    if (!isConverted && !rdvMode && data.result !== CallResult.NOT_INTERESTED) {
      updateData.rawState = updateData.rawState || "TRANSFERE_APPELS";
      updateData.source = "APPELS";
    }
    if (!isConverted && newStatus) updateData.status = newStatus;
    if (data.comment?.trim()) {
      updateData.notes = await notesWithRemark(
        followUp.prospect.notes,
        followUp.prospect.response,
        [data.comment.trim()],
        user.name
      );
      updateData.response = null;
    }

    await prisma.prospect.update({
      where: { id: prospectId },
      data: updateData,
    });
  } else if (clientId && data.comment?.trim()) {
    const client = await prisma.client.findUnique({
      where: { id: clientId },
      select: { notes: true },
    });
    await prisma.client.update({
      where: { id: clientId },
      data: { notes: appendRemarkToNotes(client?.notes, data.comment.trim(), user.name) },
    });
  }

  // 3. Mettre à jour la relance et programmer l'étape suivante si applicable
  let nextFollowUp: any = null;
  if (data.result === CallResult.NOT_INTERESTED) {
    await prisma.followUp.update({
      where: { id: followUp.id },
      data: {
        status: FollowUpStatus.LOST,
        completedAt: now,
        notes: data.comment?.trim() || "Prospect non intéressé lors de l'appel",
      },
    });
    await closeScheduledFollowUpsForContact({
      prospectId,
      clientId,
      exceptFollowUpId: followUp.id,
    });
  } else if (data.result === CallResult.INTERESTED) {
    await prisma.followUp.update({
      where: { id: followUp.id },
      data: {
        status: FollowUpStatus.COMPLETED,
        completedAt: now,
        notes: data.comment?.trim() || "Intéressé suite à appel (+3j)",
      },
    });
    const day3 = new Date(now.getTime() + 1000 * 60 * 60 * 24 * 3);
    nextFollowUp = await resolveNextFollowUp(followUp, user.id, () =>
      prisma.followUp.create({
        data: {
          prospectId: prospectId || null,
          clientId: clientId || null,
          appointmentId: followUp.appointmentId,
          sourceType: followUp.sourceType,
          userId: followUp.userId || user.id,
          stepNumber: followUp.stepNumber + 1,
          scheduledAt: day3,
          status: FollowUpStatus.SCHEDULED,
          notes: `[Relance suite appel] Intéressé : ${data.comment?.trim() || "À relancer à +3j"}`,
        },
      })
    );
  } else if (data.result === CallResult.UNREACHABLE) {
    await prisma.followUp.update({
      where: { id: followUp.id },
      data: {
        status: FollowUpStatus.COMPLETED,
        completedAt: now,
        notes: data.comment?.trim() || "Appel : injoignable (À relancer +1j)",
      },
    });
    const day1 = new Date(now.getTime() + 1000 * 60 * 60 * 24);
    nextFollowUp = await resolveNextFollowUp(followUp, user.id, () =>
      prisma.followUp.create({
        data: {
          prospectId: prospectId || null,
          clientId: clientId || null,
          appointmentId: followUp.appointmentId,
          sourceType: "UNREACHABLE",
          delayLabel: "1 jour",
          userId: followUp.userId || user.id,
          stepNumber: followUp.stepNumber + 1,
          scheduledAt: day1,
          status: FollowUpStatus.SCHEDULED,
          notes: `[Relance suite appel] Injoignable : ${data.comment?.trim() || "À relancer après 1 jour"}`,
        },
      })
    );
  } else if (
    data.result === CallResult.CALLBACK_REQUESTED ||
    data.result === CallResult.NO_ANSWER
  ) {
    await prisma.followUp.update({
      where: { id: followUp.id },
      data: {
        status: FollowUpStatus.COMPLETED,
        completedAt: now,
        notes: data.comment?.trim() || `Appel : ${data.result} (À relancer +7j)`,
      },
    });
    const day7 = new Date(now.getTime() + 1000 * 60 * 60 * 24 * 7);
    nextFollowUp = await resolveNextFollowUp(followUp, user.id, () =>
      prisma.followUp.create({
        data: {
          prospectId: prospectId || null,
          clientId: clientId || null,
          appointmentId: followUp.appointmentId,
          sourceType: followUp.sourceType,
          userId: followUp.userId || user.id,
          stepNumber: followUp.stepNumber + 1,
          scheduledAt: day7,
          status: FollowUpStatus.SCHEDULED,
          notes: `[Relance suite appel] ${
            data.result === CallResult.NO_ANSWER ? "Pas de réponse" : "À rappeler"
          } : ${data.comment?.trim() || "À relancer à +7j"}`,
        },
      })
    );
  } else if (data.result === CallResult.APPOINTMENT_BOOKED) {
    await prisma.followUp.update({
      where: { id: followUp.id },
      data: {
        status: FollowUpStatus.COMPLETED,
        completedAt: now,
        notes: data.comment?.trim() || "RDV fixé lors de l'appel",
      },
    });
    await closeOtherScheduledFollowUps(
      followUp,
      "Relance clôturée : rendez-vous fixé"
    );
  }

  try {
    await createAuditLog({
      userId: user.id,
      action: "LOG_FOLLOWUP_CALL",
      module: "CALLS",
      entityId: call.id,
      details: {
        prospectId,
        clientId,
        followUpId: followUp.id,
        result: data.result,
        comment: data.comment,
      },
    });
  } catch (auditErr) {
    console.warn("Audit log error:", auditErr);
  }

  revalidatePath("/relances");
  revalidatePath("/appels");
  revalidatePath("/prospection");
  revalidatePath("/dashboard");

  return { success: true, call, nextFollowUp };
}

/**
 * Marque immédiatement la relance comme TERMINÉE (status: COMPLETED) en 1 clic direct
 * et enregistre l'appel dans l'historique sans replanifier de relance.
 */
export async function directCompleteFollowUpCallAction(followUpId: string) {
  const user = await requireAuth();

  const followUp = await prisma.followUp.findUnique({
    where: { id: followUpId },
    include: { prospect: true, client: true },
  });

  if (!followUp || (!followUp.prospectId && !followUp.clientId)) {
    throw new Error("Relance ou contact introuvable.");
  }

  const now = new Date();
  const prospectId = followUp.prospectId;
  const clientId = followUp.clientId;
  const rdvMode = isRdvFollowUp(followUp);

  // 1. Enregistrer dans la table Call (historique des appels)
  const call = await prisma.call.create({
    data: {
      prospectId: prospectId || null,
      clientId: clientId || null,
      userId: user.id,
      result: CallResult.INTERESTED,
      comment: `Appel effectué (+ APPEL direct) — Relance étape ${followUp.stepNumber} clôturée`,
      durationSeconds: 60,
      calledAt: now,
    },
  });

  // 2. Mettre à jour le prospect s'il existe
  if (prospectId && followUp.prospect) {
    const isConverted = followUp.prospect.status === ProspectStatus.CONVERTED;
    await prisma.prospect.update({
      where: { id: prospectId },
      data: {
        callStatus: "EFFECTUE",
        ...(!isConverted && !rdvMode ? { rawState: "TRANSFERE_APPELS", source: "APPELS" } : {}),
        prospectionDate: now,
        assignedToId: followUp.userId || user.id,
      },
    });
  }

  // 3. Mettre à jour la relance directement en TERMINÉE (COMPLETED)
  const updatedFollowUp = await prisma.followUp.update({
    where: { id: followUp.id },
    data: {
      status: FollowUpStatus.COMPLETED,
      completedAt: now,
      notes: followUp.notes
        ? `${followUp.notes} [Appel direct effectué]`
        : "Appel direct effectué — Relance terminée",
    },
  });

  if (rdvMode) {
    await scheduleNextRdvFollowUp(followUp, user.id);
  }

  try {
    await createAuditLog({
      userId: user.id,
      action: "DIRECT_COMPLETE_FOLLOWUP_CALL",
      module: "FOLLOWUPS",
      entityId: followUp.id,
      details: {
        prospectId,
        clientId,
        prospectName: followUp.prospect?.companyName || followUp.client?.companyName,
        callId: call.id,
      },
    });
  } catch (auditErr) {
    console.warn("Audit log error:", auditErr);
  }

  revalidatePath("/relances");
  revalidatePath("/appels");
  revalidatePath("/prospection");
  revalidatePath("/dashboard");

  return { success: true, followUp: updatedFollowUp, call };
}

export async function updateFollowUpRemarksAndNotesAction(data: {
  followUpId: string;
  prospectId?: string | null;
  clientId?: string | null;
  notes?: string | null;
  response?: string | null;
  followUpNotes?: string | null;
}) {
  const user = await requireAuth();

  const followUp = await prisma.followUp.findUnique({
    where: { id: data.followUpId },
    select: { id: true, prospectId: true, clientId: true },
  });
  if (!followUp) {
    throw new Error("Relance introuvable.");
  }

  const prospectId = data.prospectId || followUp.prospectId;
  const clientId = data.clientId || followUp.clientId;

  let updatedProspect = null;
  let updatedClient = null;
  if (prospectId) {
    const current = await prisma.prospect.findUnique({
      where: { id: prospectId },
      select: { notes: true, response: true },
    });
    if (!current) {
      throw new Error("Prospect introuvable.");
    }
    const prospectUpdateData: { notes?: string | null; response?: string | null } = {};
    if (data.notes !== undefined || data.response !== undefined) {
      let nextNotes = data.notes !== undefined
        ? preserveNoteMetadata(current.notes, data.notes)
        : current.notes || null;
      nextNotes = mergeLegacyFieldsIntoRemarks(nextNotes, data.response ?? current.response, data.followUpNotes) || null;
      prospectUpdateData.notes = nextNotes;
      prospectUpdateData.response = null;
    }

    updatedProspect = await prisma.prospect.update({
      where: { id: prospectId },
      data: prospectUpdateData,
      select: { id: true, notes: true, response: true },
    });
  } else if (clientId && data.notes !== undefined) {
    const current = await prisma.client.findUnique({
      where: { id: clientId },
      select: { notes: true },
    });
    if (!current) {
      throw new Error("Client introuvable.");
    }
    updatedClient = await prisma.client.update({
      where: { id: clientId },
      data: {
        notes: mergeLegacyFieldsIntoRemarks(
          preserveNoteMetadata(current.notes, data.notes),
          null,
          data.followUpNotes
        ) || null,
      },
      select: { id: true, notes: true },
    });
  } else {
    throw new Error("Contact introuvable pour cette relance.");
  }

  let updatedFollowUp = null;

  try {
    await createAuditLog({
      userId: user.id,
      action: "UPDATE_REMARKS_AND_RESPONSE",
      module: "FOLLOWUPS",
      entityId: data.followUpId,
      details: {
        prospectId,
        clientId,
        notes: data.notes,
        response: data.response,
        followUpNotes: data.followUpNotes,
      },
    });
  } catch (auditErr) {
    console.warn("Audit log error:", auditErr);
  }

  revalidatePath("/relances");
  revalidatePath("/prospection");
  revalidatePath("/appels");
  revalidatePath("/dashboard");

  return {
    success: true,
    prospect: updatedProspect,
    client: updatedClient,
    followUp: updatedFollowUp,
    notes: updatedProspect?.notes ?? updatedClient?.notes ?? data.notes ?? null,
    message: "Remarques et réponses enregistrées avec succès.",
  };
}

