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

  const prospect = await prisma.prospect.findUnique({
    where: { id: data.prospectId },
    select: { id: true, companyName: true, phone: true, assignedToId: true },
  });
  if (prospect) {
    const scheduledAt = parseAlgiersDateTime(data.scheduledAt);
    const existingContact = await prisma.calendarCommercialContact.findFirst({
      where: {
        prospectId: prospect.id,
        scheduledAt,
        channel: "Téléphone",
      },
      select: { id: true },
    });
    if (!existingContact) {
      await prisma.calendarCommercialContact.create({
        data: {
          prospectId: prospect.id,
          name: prospect.companyName,
          phone: prospect.phone,
          channel: "Téléphone",
          scheduledAt,
          assignedToId: prospect.assignedToId || user.id,
          createdById: user.id,
          notes: data.notes?.trim() || "Appel programmé",
        },
      });
    }
  }

  revalidatePath("/appels");
  revalidatePath("/relances");
  revalidatePath("/rendez-vous");
  revalidatePath("/dashboard");
  return result;
}
