"use server";

import { prisma } from "@/lib/prisma";
import { requireAuth } from "@/lib/auth";
import { createAuditLog } from "@/lib/audit";
import { AppointmentType, AppointmentStatus, ProspectStatus, CallResult, FollowUpStatus } from "@prisma/client";
import { revalidatePath } from "next/cache";
import { dispatchAppointmentCreatedNotifications } from "@/actions/notifications";
import { buildGoogleCalendarUrl } from "@/lib/googleCalendar";
import { syncAppointmentCalendarInvite } from "@/lib/appointmentCalendarSync";
import { NON_RELANCE_APPOINTMENT_WHERE } from "@/lib/appointment-filters";
import { addRemarkEntry, getLatestRemarkText } from "@/lib/remarks";
import { buildRdvFollowUpSchedule, RDV_FOLLOWUP_WHERE_OR } from "@/lib/followups-rdv";
import { isCancelledRdvCallComment, isProspectNotInterested } from "@/lib/followup-eligibility";
import { closeNotInterestedFollowUps, isClientNotInterested } from "@/lib/close-not-interested-followups";

function parseAppointmentDateTime(value: string) {
  const trimmed = value.trim();
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(trimmed)) {
    return new Date(`${trimmed}:00+01:00`);
  }
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}$/.test(trimmed)) {
    return new Date(`${trimmed}+01:00`);
  }
  return new Date(trimmed);
}

async function sendCalendarInvite(appointmentId: string, method: "REQUEST" | "CANCEL" = "REQUEST") {
  try {
    return await syncAppointmentCalendarInvite(appointmentId, method);
  } catch (syncErr) {
    console.warn("Invitation agenda non envoyée:", syncErr);
    return { sent: false };
  }
}

/**
 * Crée (de manière idempotente) les relances post-RDV :
 * - Passage / RDV Effectué : prochaine étape seulement (+1 semaine, puis +1 mois, puis +3 mois)
 * - RDV Annulé : prochaine étape seulement (+1 jour, puis +2 jours, puis +3 jours)
 */
async function syncSingleAppointmentFollowUps(params: {
  appointmentId: string;
  status: AppointmentStatus;
  prospectId: string | null;
  clientId: string | null;
  userId: string;
  refDate: Date;
  remark: string;
  prospectNotInterested?: boolean;
  clientNotInterested?: boolean;
}) {
  const { appointmentId, status, prospectId, clientId, userId, refDate, remark } = params;
  if (status !== AppointmentStatus.COMPLETED && status !== AppointmentStatus.CANCELLED) {
    return 0;
  }
  if (!prospectId && !clientId) {
    return 0;
  }

  if (prospectId) {
    const prospectNotInterested =
      params.prospectNotInterested ??
      Boolean(
        await prisma.prospect.findUnique({
          where: { id: prospectId },
          select: { rawState: true, callStatus: true, status: true },
        }).then((prospect) => prospect && isProspectNotInterested(prospect))
      );
    if (prospectNotInterested) {
      return 0;
    }
  }
  if (clientId && (params.clientNotInterested ?? (await isClientNotInterested(clientId)))) {
    return 0;
  }

  const targetSourceType = status === AppointmentStatus.COMPLETED ? "RDV_COMPLETED" : "RDV_CANCELLED";
  const oppositeSourceType = status === AppointmentStatus.COMPLETED ? "RDV_CANCELLED" : "RDV_COMPLETED";

  // Clôturer d'éventuelles relances en attente du statut opposé pour ce même RDV
  await prisma.followUp.updateMany({
    where: {
      appointmentId,
      sourceType: oppositeSourceType,
      status: FollowUpStatus.SCHEDULED,
    },
    data: {
      status: FollowUpStatus.LOST,
      notes: `Clôturée automatiquement suite au passage du RDV en ${status === AppointmentStatus.COMPLETED ? "Effectué" : "Annulé"}`,
    },
  });

  // Vérifier si les relances pour ce RDV et ce statut existent déjà
  const existingCount = await prisma.followUp.count({
    where: {
      appointmentId,
      sourceType: targetSourceType,
    },
  });
  if (existingCount > 0) {
    return 0;
  }

  const nextStep = buildRdvFollowUpSchedule(
    status === AppointmentStatus.COMPLETED ? "COMPLETED" : "CANCELLED",
    refDate,
    remark
  )[0];

  if (!nextStep) {
    return 0;
  }

  await prisma.followUp.create({
    data: {
      prospectId,
      clientId,
      appointmentId,
      userId,
      stepNumber: nextStep.stepNumber,
      sourceType: nextStep.sourceType,
      delayLabel: nextStep.delayLabel,
      scheduledAt: nextStep.scheduledAt,
      status: FollowUpStatus.SCHEDULED,
      notes: nextStep.notes,
    },
  });

  return 1;
}

export async function syncPostAppointmentFollowUpsInternal(fallbackUserId?: string) {
  try {
    const linkedFollowUps = await prisma.followUp.findMany({
      where: { appointmentId: { not: null } },
      select: { appointmentId: true },
    });
    const linkedAppointmentIds = [
      ...new Set(linkedFollowUps.map((row) => row.appointmentId).filter((id): id is string => Boolean(id))),
    ];

    const finishedAppts = await prisma.appointment.findMany({
      where: {
        status: { in: [AppointmentStatus.COMPLETED, AppointmentStatus.CANCELLED] },
        OR: [{ prospectId: { not: null } }, { clientId: { not: null } }],
        ...(linkedAppointmentIds.length > 0 ? { id: { notIn: linkedAppointmentIds } } : {}),
        ...NON_RELANCE_APPOINTMENT_WHERE,
      },
      select: {
        id: true,
        status: true,
        notes: true,
        prospectId: true,
        clientId: true,
        userId: true,
        startTime: true,
        updatedAt: true,
      },
      take: 100,
    });

    const prospectIds = [
      ...new Set(finishedAppts.map((appt) => appt.prospectId).filter((id): id is string => Boolean(id))),
    ];
    const prospectFollowUps = prospectIds.length
      ? await prisma.followUp.findMany({
          where: { prospectId: { in: prospectIds } },
          select: { prospectId: true, notes: true, sourceType: true },
        })
      : [];
    const followUpsByProspect = new Map<string, typeof prospectFollowUps>();
    for (const followUp of prospectFollowUps) {
      if (!followUp.prospectId) continue;
      const current = followUpsByProspect.get(followUp.prospectId) || [];
      current.push(followUp);
      followUpsByProspect.set(followUp.prospectId, current);
    }

    const clientIds = [
      ...new Set(finishedAppts.map((appt) => appt.clientId).filter((id): id is string => Boolean(id))),
    ];
    const [prospects, clientCalls] = await Promise.all([
      prospectIds.length
        ? prisma.prospect.findMany({
            where: { id: { in: prospectIds } },
            select: { id: true, rawState: true, callStatus: true, status: true },
          })
        : Promise.resolve([]),
      clientIds.length
        ? prisma.call.findMany({
            where: { clientId: { in: clientIds } },
            orderBy: { calledAt: "desc" },
            select: { clientId: true, result: true, comment: true },
          })
        : Promise.resolve([]),
    ]);
    const prospectNotInterested = new Set(
      prospects.filter((prospect) => isProspectNotInterested(prospect)).map((prospect) => prospect.id)
    );
    const latestClientCall = new Map<string, { result: string; comment: string | null }>();
    for (const call of clientCalls) {
      if (!call.clientId || latestClientCall.has(call.clientId)) continue;
      latestClientCall.set(call.clientId, { result: call.result, comment: call.comment });
    }

    let synced = 0;
    const changedAppointmentIds: string[] = [];
    const changedProspectIds: string[] = [];
    const changedClientIds: string[] = [];
    for (const appt of finishedAppts) {
      const hasLegacyRdv = Boolean(
        (appt.prospectId ? followUpsByProspect.get(appt.prospectId) : undefined)?.some(
          (f) =>
            f.sourceType === "RDV_COMPLETED" ||
            f.sourceType === "RDV_CANCELLED" ||
            (f.notes || "").toUpperCase().includes("[RDV EFFECTU") ||
            (f.notes || "").toUpperCase().includes("[RDV ANNUL")
        )
      );
      if (hasLegacyRdv) continue;

      const isCompleted = appt.status === AppointmentStatus.COMPLETED;
      const remark =
        getLatestRemarkText(appt.notes) ||
        (isCompleted ? "Passage / RDV effectué" : "Rendez-vous annulé");
      const latestCall = appt.clientId ? latestClientCall.get(appt.clientId) : undefined;
      const clientNotInterested = Boolean(
        latestCall && latestCall.result === CallResult.NOT_INTERESTED && !isCancelledRdvCallComment(latestCall.comment)
      );

      const created = await syncSingleAppointmentFollowUps({
        appointmentId: appt.id,
        status: appt.status,
        prospectId: appt.prospectId,
        clientId: appt.clientId,
        userId: appt.userId || fallbackUserId || "",
        refDate: appt.startTime || appt.updatedAt || new Date(),
        remark,
        prospectNotInterested: appt.prospectId ? prospectNotInterested.has(appt.prospectId) : false,
        clientNotInterested,
      });
      const skipped =
        (appt.prospectId ? prospectNotInterested.has(appt.prospectId) : false) ||
        Boolean(appt.clientId && clientNotInterested);
      if (!skipped) {
        changedAppointmentIds.push(appt.id);
        if (appt.prospectId) changedProspectIds.push(appt.prospectId);
        if (appt.clientId) changedClientIds.push(appt.clientId);
      }
      if (created > 0) synced++;
    }

    return { synced, failed: false, changedAppointmentIds, changedProspectIds, changedClientIds };
  } catch (e) {
    console.warn("Auto sync post appointment followups error:", e);
    return { synced: 0, failed: true, changedAppointmentIds: [] as string[], changedProspectIds: [] as string[], changedClientIds: [] as string[] };
  }
}

export async function createAppointmentAction(data: {
  title: string;
  type: AppointmentType;
  startTime: string;
  endTime: string;
  durationMin?: number;
  location?: string;
  notes?: string;
  prospectId?: string;
  clientId?: string;
  assignedUserId?: string;
}) {
  const user = await requireAuth();
  const { getMeetingRules, filterMeetingUsers } = await import("@/lib/directionAccess");
  const meetingRules = await getMeetingRules(user.id);
  const { getUnifiedCalendarAccess } = await import("@/lib/unifiedCalendarAccess");
  const calendarAccess = await getUnifiedCalendarAccess(user);
  if (!calendarAccess.any && !meetingRules.canCreate) {
    throw new Error("Ce profil n'est pas autorisé à assister aux réunions.");
  }
  const assignedUserId = data.assignedUserId || user.id;
  if (data.assignedUserId || calendarAccess.any) {
    const assignee = await prisma.user.findFirst({
      where: { id: assignedUserId, isActive: true },
      select: { id: true },
    });
    if (!assignee) {
      throw new Error("Ce collaborateur est introuvable ou inactif.");
    }
  } else {
    const allowedAssignees = filterMeetingUsers(
      [{ id: assignedUserId }],
      meetingRules,
      meetingRules.blockedIds
    );
    if (allowedAssignees.length === 0) {
      throw new Error("Cette personne n'est pas autorisée à assister aux réunions.");
    }
  }

  const appt = await prisma.appointment.create({
    data: {
      title: data.title.trim(),
      type: data.type,
      startTime: parseAppointmentDateTime(data.startTime),
      endTime: parseAppointmentDateTime(data.endTime),
      durationMin: data.durationMin || 60,
      location: data.location?.trim() || null,
      notes: data.notes?.trim() || null,
      prospectId: data.prospectId || null,
      clientId: data.clientId || null,
      userId: assignedUserId,
      status: AppointmentStatus.SCHEDULED,
    },
    include: {
      prospect: { select: { companyName: true } },
      client: { select: { companyName: true } },
      user: { select: { name: true } },
    },
  });

  if (data.prospectId) {
    await prisma.prospect.update({
      where: { id: data.prospectId },
      data: {
        status: ProspectStatus.MEETING_SCHEDULED,
        rawState: "RDV PRIS",
        callStatus: "EFFECTUE",
        prospectionDate: new Date(),
      },
    });

    try {
      await prisma.call.create({
        data: {
          prospectId: data.prospectId,
          userId: user.id,
          result: CallResult.APPOINTMENT_BOOKED,
          comment: `Rendez-vous planifié : ${data.title.trim()} (${parseAppointmentDateTime(data.startTime).toLocaleString("fr-FR", { timeZone: "Africa/Algiers" })})`,
          durationSeconds: 120,
          calledAt: new Date(),
        },
      });
    } catch (e) {
      console.warn("Call log for appointment skipped:", e);
    }
  }

  await createAuditLog({
    userId: user.id,
    action: "CREATE_APPOINTMENT",
    module: "APPOINTMENTS",
    entityId: appt.id,
    details: { title: appt.title, type: appt.type, date: appt.startTime },
  });

  // Notifier TOUS les collaborateurs
  try {
    await dispatchAppointmentCreatedNotifications({
      appointmentId: appt.id,
      title: appt.title,
      startTime: appt.startTime,
      creatorName: user.name,
      location: appt.location,
      prospectName: appt.prospect?.companyName || appt.client?.companyName || null,
      assignedUserName: appt.user?.name || null,
    });
  } catch (notifErr) {
    console.warn("Erreur envoi notification rendez-vous:", notifErr);
  }

  revalidatePath("/rendez-vous");
  revalidatePath("/prospection");
  revalidatePath("/appels");
  revalidatePath("/dashboard");
  revalidatePath("/equipes");
  revalidatePath("/rh");
  revalidatePath("/calendrier-technicien");

  const googleCalendarUrl = buildGoogleCalendarUrl({
    title: appt.title,
    startTime: appt.startTime,
    endTime: appt.endTime,
    location: appt.location,
    description: appt.notes,
    targetName: appt.prospect?.companyName || appt.client?.companyName || null,
    assignedUserName: appt.user?.name || null,
  });

  const calendarInvite = await sendCalendarInvite(appt.id, "REQUEST");

  return { success: true, appointment: appt, googleCalendarUrl, calendarInvitesSent: calendarInvite.sent };
}

export async function getAppointments(params: {
  userId?: string;
  month?: number;
  year?: number;
} = {}) {
  await requireAuth();

  const whereClause: any = {
    ...NON_RELANCE_APPOINTMENT_WHERE,
  };
  if (params.userId && params.userId !== "ALL") {
    whereClause.userId = params.userId;
  }

  const appointments = await prisma.appointment.findMany({
    where: whereClause,
    include: {
      user: { select: { id: true, name: true } },
      prospect: {
        select: {
          id: true,
          companyName: true,
          phone: true,
          sector: true,
          status: true,
          address: true,
          email: true,
          notes: true,
          response: true,
          callStatus: true,
        },
      },
      client: { select: { id: true, companyName: true, phone: true } },
    },
    orderBy: { startTime: "asc" },
  });

  return appointments;
}

export async function updateAppointmentStatus(
  id: string,
  status: AppointmentStatus,
  notes?: string
) {
  const user = await requireAuth();

  const existing = await prisma.appointment.findUnique({
    where: { id },
    include: { prospect: true },
  });

  const updated = await prisma.appointment.update({
    where: { id },
    data: {
      status,
      notes:
        notes !== undefined && notes.trim() !== ""
          ? addRemarkEntry(existing?.notes, notes.trim(), user.name)
          : existing?.notes,
    },
  });

  // Automatically schedule RDV follow-ups when RDV / Passage is Effectué or Annulé :
  // - Effectué : +1 semaine, +1 mois, +3 mois
  // - Annulé   : +1 jour, +2 jours, +3 jours
  if (
    existing &&
    (existing.prospectId || existing.clientId) &&
    (status === AppointmentStatus.COMPLETED || status === AppointmentStatus.CANCELLED)
  ) {
    const now = new Date();
    const isCompleted = status === AppointmentStatus.COMPLETED;
    const typeLabel = isCompleted ? "RDV EFFECTUÉ" : "RDV ANNULÉ";
    const remarkClean =
      notes?.trim() ||
      getLatestRemarkText(existing.notes) ||
      (isCompleted ? "Passage / RDV effectué" : "Rendez-vous annulé");

    if (existing.prospectId) {
      const prospectId = existing.prospectId;

      // Update prospect with remark and state (preserve CONVERTED status if already converted)
      await prisma.prospect.update({
        where: { id: prospectId },
        data: {
          notes: addRemarkEntry(existing?.prospect?.notes, `[${typeLabel}] ${remarkClean}`, user.name),
          ...(existing?.prospect?.status !== ProspectStatus.CONVERTED
            ? {
                rawState: isCompleted ? "RDV EFFECTUE" : "RDV ANNULE",
                callStatus: "EFFECTUE",
              }
            : {}),
        },
      });

      try {
        await prisma.call.create({
          data: {
            prospectId,
            userId: user.id,
            result: isCompleted ? CallResult.INTERESTED : CallResult.NOT_INTERESTED,
            comment: `[${typeLabel}] ${remarkClean}`,
            durationSeconds: isCompleted ? 300 : 60,
            calledAt: now,
          },
        });
      } catch (e) {
        console.warn("Call log skipped:", e);
      }
    }

    await syncSingleAppointmentFollowUps({
      appointmentId: existing.id,
      status,
      prospectId: existing.prospectId,
      clientId: existing.clientId,
      userId: existing.userId || user.id,
      refDate: now,
      remark: remarkClean,
    });
  }

  await createAuditLog({
    userId: user.id,
    action: "UPDATE_APPOINTMENT_STATUS",
    module: "APPOINTMENTS",
    entityId: id,
    details: { status, notes },
  });

  revalidatePath("/rendez-vous");
  revalidatePath("/relances");
  revalidatePath("/prospection");
  revalidatePath("/appels");
  revalidatePath("/dashboard");

  await sendCalendarInvite(id, status === AppointmentStatus.CANCELLED ? "CANCEL" : "REQUEST");

  return { success: true, appointment: updated };
}

export async function updateAppointmentAction(data: {
  id: string;
  title?: string;
  type?: AppointmentType;
  startTime?: string;
  endTime?: string;
  durationMin?: number;
  location?: string;
  notes?: string;
  assignedUserId?: string;
  status?: AppointmentStatus;
}) {
  const user = await requireAuth();

  const existing = await prisma.appointment.findUnique({
    where: { id: data.id },
    include: { prospect: true, client: true },
  });

  if (!existing) {
    return { error: "Rendez-vous introuvable." };
  }

  const updateData: any = {};
  if (data.title !== undefined) updateData.title = data.title.trim();
  if (data.type !== undefined) updateData.type = data.type;
  if (data.startTime !== undefined) updateData.startTime = parseAppointmentDateTime(data.startTime);
  if (data.endTime !== undefined) updateData.endTime = parseAppointmentDateTime(data.endTime);
  if (data.durationMin !== undefined) updateData.durationMin = Number(data.durationMin);
  if (data.location !== undefined) updateData.location = data.location.trim() || null;
  if (data.notes !== undefined) updateData.notes = data.notes.trim() || null;
  if (data.assignedUserId !== undefined) updateData.userId = data.assignedUserId || null;
  if (data.status !== undefined) updateData.status = data.status;

  const updated = await prisma.appointment.update({
    where: { id: data.id },
    data: updateData,
    include: {
      user: { select: { id: true, name: true } },
      prospect: {
        select: {
          id: true,
          companyName: true,
          phone: true,
          sector: true,
          status: true,
          address: true,
          email: true,
          notes: true,
          response: true,
          callStatus: true,
        },
      },
      client: { select: { id: true, companyName: true, phone: true } },
    },
  });

  // If notes were updated and linked to prospect, reflect in prospect notes
  if (data.notes && existing.prospectId) {
    try {
      await prisma.prospect.update({
        where: { id: existing.prospectId },
        data: { notes: data.notes.trim() },
      });
    } catch {}
  }

  // If status transitioned to COMPLETED or CANCELLED via edit modal, schedule RDV follow-ups
  if (
    data.status !== undefined &&
    data.status !== existing.status &&
    (data.status === AppointmentStatus.COMPLETED || data.status === AppointmentStatus.CANCELLED) &&
    (updated.prospectId || updated.clientId)
  ) {
    const isCompleted = data.status === AppointmentStatus.COMPLETED;
    const remarkClean =
      data.notes?.trim() ||
      getLatestRemarkText(updated.notes) ||
      (isCompleted ? "Passage / RDV effectué" : "Rendez-vous annulé");

    if (updated.prospectId && existing.prospect?.status !== ProspectStatus.CONVERTED) {
      try {
        await prisma.prospect.update({
          where: { id: updated.prospectId },
          data: {
            rawState: isCompleted ? "RDV EFFECTUE" : "RDV ANNULE",
            callStatus: "EFFECTUE",
          },
        });
      } catch {}
    }

    await syncSingleAppointmentFollowUps({
      appointmentId: updated.id,
      status: data.status,
      prospectId: updated.prospectId,
      clientId: updated.clientId,
      userId: updated.userId || user.id,
      refDate: new Date(),
      remark: remarkClean,
    });
  }

  await createAuditLog({
    userId: user.id,
    action: "UPDATE_APPOINTMENT",
    module: "APPOINTMENTS",
    entityId: data.id,
    details: { changes: updateData },
  });

  revalidatePath("/rendez-vous");
  revalidatePath("/prospection");
  revalidatePath("/appels");
  revalidatePath("/dashboard");
  revalidatePath("/relances");

  await sendCalendarInvite(
    data.id,
    data.status === AppointmentStatus.CANCELLED ? "CANCEL" : "REQUEST"
  );

  return { success: true, appointment: updated };
}

export async function updateAppointmentRemarksAction(id: string, notes: string) {
  const user = await requireAuth();
  const existing = await prisma.appointment.findUnique({
    where: { id },
    select: { id: true },
  });
  if (!existing) throw new Error("Rendez-vous introuvable.");

  const updated = await prisma.appointment.update({
    where: { id },
    data: { notes: notes.trim() || null },
    select: { id: true, notes: true },
  });

  await createAuditLog({
    userId: user.id,
    action: "UPDATE_APPOINTMENT_REMARKS",
    module: "APPOINTMENTS",
    entityId: id,
    details: "Mise à jour des commentaires du rendez-vous",
  });

  revalidatePath("/rendez-vous");
  return { success: true, notes: updated.notes };
}

export async function rescheduleAppointmentAction(data: {
  id: string;
  date: string; // YYYY-MM-DD
  startTime: string; // HH:mm
  endTime?: string; // HH:mm
  durationMin?: number;
  notes?: string;
}) {
  const user = await requireAuth();

  const startDateTime = parseAppointmentDateTime(`${data.date}T${data.startTime}:00`);
  const endDateTime = data.endTime
    ? parseAppointmentDateTime(`${data.date}T${data.endTime}:00`)
    : new Date(startDateTime.getTime() + (data.durationMin || 60) * 60 * 1000);

  const existing = await prisma.appointment.findUnique({ where: { id: data.id } });

  const updated = await prisma.appointment.update({
    where: { id: data.id },
    data: {
      startTime: startDateTime,
      endTime: endDateTime,
      durationMin: data.durationMin || 60,
      notes:
        data.notes !== undefined && data.notes.trim() !== ""
          ? addRemarkEntry(existing?.notes, data.notes.trim(), user.name)
          : existing?.notes,
      status: AppointmentStatus.SCHEDULED, // Reset to scheduled on reschedule
    },
    include: {
      user: { select: { id: true, name: true } },
      prospect: {
        select: {
          id: true,
          companyName: true,
          phone: true,
          sector: true,
          status: true,
          address: true,
          email: true,
          notes: true,
          response: true,
          callStatus: true,
        },
      },
      client: { select: { id: true, companyName: true, phone: true } },
    },
  });

  await createAuditLog({
    userId: user.id,
    action: "RESCHEDULE_APPOINTMENT",
    module: "APPOINTMENTS",
    entityId: data.id,
    details: { newStart: startDateTime, newEnd: endDateTime },
  });

  revalidatePath("/rendez-vous");
  revalidatePath("/prospection");
  revalidatePath("/appels");

  await sendCalendarInvite(data.id, "REQUEST");

  return { success: true, appointment: updated };
}

export async function sendAppointmentCalendarInviteAction(id: string) {
  await requireAuth();
  const invite = await sendCalendarInvite(id, "REQUEST");
  if (!invite.sent) {
    throw new Error("L'invitation Google Agenda n'a pas pu être envoyée.");
  }
  return { success: true };
}

export async function getPostAppointmentFollowUps(params: {
  userId?: string;
} = {}) {
  const user = await requireAuth();

  await syncPostAppointmentFollowUpsInternal(user.id);
  try {
    await closeNotInterestedFollowUps();
  } catch (closeErr) {
    console.error("Close not-interested follow-ups error:", closeErr);
  }

  const whereClause: any = {
    OR: RDV_FOLLOWUP_WHERE_OR,
  };
  if (params.userId && params.userId !== "ALL") {
    whereClause.userId = params.userId;
  }

  const followUps = await prisma.followUp.findMany({
    where: whereClause,
    include: {
      prospect: {
        include: {
          assignedTo: { select: { id: true, name: true } },
          appointments: {
            select: { id: true, status: true, title: true, type: true, startTime: true, notes: true },
            orderBy: { startTime: "desc" },
          },
        },
      },
      client: {
        select: {
          id: true,
          companyName: true,
          contactName: true,
          phone: true,
          sector: true,
          wilaya: true,
          address: true,
          notes: true,
          email: true,
        },
      },
      appointment: {
        select: {
          id: true,
          title: true,
          type: true,
          status: true,
          startTime: true,
          location: true,
          notes: true,
        },
      },
      user: { select: { id: true, name: true } },
    },
    orderBy: { scheduledAt: "asc" },
  });

  return followUps.filter((followUp) => {
    if (followUp.status !== FollowUpStatus.SCHEDULED) return true;
    if (followUp.prospect && isProspectNotInterested(followUp.prospect)) return false;
    return true;
  });
}

export async function getPostAppointmentFollowUpsCount() {
  const user = await requireAuth();
  await syncPostAppointmentFollowUpsInternal(user.id);
  try {
    await closeNotInterestedFollowUps();
  } catch (closeErr) {
    console.error("Close not-interested follow-ups error:", closeErr);
  }
  const isPrivileged = ["ADMIN", "SALES_DIRECTOR"].includes(user.role);

  return prisma.followUp.count({
    where: {
      ...(isPrivileged ? {} : { userId: user.id }),
      status: FollowUpStatus.SCHEDULED,
      OR: RDV_FOLLOWUP_WHERE_OR,
    },
  });
}

export async function deleteAppointmentAction(id: string) {
  const user = await requireAuth();

  const existing = await prisma.appointment.findUnique({
    where: { id },
    include: { prospect: true },
  });

  if (!existing) {
    return { error: "Rendez-vous introuvable." };
  }

  await sendCalendarInvite(id, "CANCEL");

  // Delete the appointment
  await prisma.appointment.delete({
    where: { id },
  });

  // If associated with a prospect, check if other appointments remain
  if (existing.prospectId) {
    const remainingAppts = await prisma.appointment.count({
      where: { prospectId: existing.prospectId },
    });

    if (remainingAppts === 0) {
      if (
        existing.prospect?.status === ProspectStatus.MEETING_SCHEDULED ||
        existing.prospect?.rawState?.includes("RDV")
      ) {
        await prisma.prospect.update({
          where: { id: existing.prospectId },
          data: {
            status: ProspectStatus.NEW,
            rawState: null,
          },
        });
      }
    }
  }

  try {
    await createAuditLog({
      userId: user.id,
      action: "DELETE_APPOINTMENT",
      module: "APPOINTMENTS",
      entityId: id,
      details: { title: existing.title, date: existing.startTime },
    });
  } catch (auditErr) {
    console.warn("Audit log error on appointment deletion:", auditErr);
  }

  revalidatePath("/rendez-vous");
  revalidatePath("/prospection");
  revalidatePath("/appels");
  revalidatePath("/dashboard");
  revalidatePath("/relances");

  return { success: true };
}

