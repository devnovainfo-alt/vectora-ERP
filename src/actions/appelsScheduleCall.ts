"use server";

import { prisma } from "@/lib/prisma";
import { requireAuth } from "@/lib/auth";
import { revalidatePath } from "next/cache";
import { scheduleCommercialActivity } from "@/actions/commercialDesk";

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

function algiersTime(value: Date) {
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: "Africa/Algiers",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(value);
}

async function mirrorProgrammedCall(params: {
  userId: string;
  prospectId: string;
  scheduledAt: Date;
  notes: string;
}) {
  const prospect = await prisma.prospect.findUnique({
    where: { id: params.prospectId },
    select: { id: true, companyName: true, phone: true, assignedToId: true },
  });
  if (!prospect) return;

  const assignedToId = prospect.assignedToId || params.userId;
  await prisma.calendarCommercialContact.create({
    data: {
      prospectId: prospect.id,
      name: prospect.companyName,
      phone: prospect.phone,
      channel: "Téléphone",
      scheduledAt: params.scheduledAt,
      assignedToId,
      createdById: params.userId,
      notes: params.notes,
    },
  });

  const code = `PROSPECT-${prospect.id}`;
  let project = await prisma.project.findUnique({ where: { code } });
  if (!project) {
    try {
      project = await prisma.project.create({
        data: {
          prospectId: prospect.id,
          name: `Régie & Tâches — ${prospect.companyName}`,
          code,
          description: "Projet créé automatiquement pour le suivi des appels programmés.",
          status: "IN_PRODUCTION",
        },
      });
    } catch (error) {
      project = await prisma.project.findUnique({ where: { code } });
      if (!project) throw error;
    }
  }

  await prisma.projectTask.create({
    data: {
      projectId: project.id,
      assigneeId: assignedToId,
      title: `Appel programmé — ${prospect.companyName}`,
      description: params.notes,
      status: "TODO",
      priority: "MEDIUM",
      dueDate: params.scheduledAt,
      dueTime: algiersTime(params.scheduledAt),
      domain: "COMMERCIAL",
    },
  });
}

export async function scheduleProspectCallFromAppels(data: {
  prospectId: string;
  scheduledAt: string;
  notes?: string;
}) {
  const user = await requireAuth();
  const result = await scheduleCommercialActivity({
    kind: "CALL",
    prospectId: data.prospectId,
    scheduledAt: data.scheduledAt,
    notes: data.notes,
  });

  const notes = data.notes?.trim() || "Appel programmé";
  await mirrorProgrammedCall({
    userId: user.id,
    prospectId: data.prospectId,
    scheduledAt: parseAlgiersDateTime(data.scheduledAt),
    notes,
  });

  revalidatePath("/relances");
  revalidatePath("/rendez-vous");
  revalidatePath("/appels");
  revalidatePath("/dashboard");
  revalidatePath("/production-commerciale");
  return result;
}
