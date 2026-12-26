"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireAuth } from "@/lib/auth";
import { createAuditLog } from "@/lib/audit";
import { getUnifiedCalendarAccess } from "@/lib/unifiedCalendarAccess";
import { COMMERCIAL_CONTACT_CHANNELS, type CommercialContactTarget } from "@/lib/commercialContactShared";
import { scheduleCommercialContactInvite } from "@/lib/commercialContactCalendarSync";

async function requireCommercialUser() {
  const user = await requireAuth();
  const access = await getUnifiedCalendarAccess(user);
  if (!access.commercial) {
    throw new Error("Vous n'êtes pas autorisé à gérer les contacts commerciaux.");
  }
  return user;
}

function isManager(role: string) {
  return role === "ADMIN" || role === "SALES_DIRECTOR";
}

function visibility(user: { id: string; role: string }) {
  return isManager(user.role) ? {} : { OR: [{ assignedToId: user.id }, { createdById: user.id }] };
}

function errorMessage(error: unknown, fallback: string) {
  if (error instanceof z.ZodError) return error.issues[0]?.message || fallback;
  console.error(fallback, error);
  return fallback;
}

export async function getCalendarCommercialContacts() {
  const user = await requireAuth();
  const access = await getUnifiedCalendarAccess(user);
  if (!access.commercial) return [];
  const contacts = await prisma.calendarCommercialContact.findMany({
    where: visibility(user),
    orderBy: { scheduledAt: "asc" },
  });
  const users = await prisma.user.findMany({
    where: { id: { in: Array.from(new Set(contacts.map((c) => c.assignedToId))) } },
    select: { id: true, name: true },
  });
  const names = new Map(users.map((u) => [u.id, u.name]));
  return contacts.map((c) => ({
    id: c.id,
    name: c.name,
    phone: c.phone,
    channel: c.channel,
    scheduledAt: c.scheduledAt.toISOString(),
    assignedToId: c.assignedToId,
    assignedToName: names.get(c.assignedToId) || "Collaborateur supprimé",
    notes: c.notes,
    completed: c.completed,
  }));
}

export async function searchCalendarCommercialTargets(query: string): Promise<CommercialContactTarget[]> {
  const user = await requireCommercialUser();
  const q = typeof query === "string" ? query.trim().slice(0, 100) : "";
  const search = q
    ? [
        { companyName: { contains: q, mode: "insensitive" as const } },
        { contactName: { contains: q, mode: "insensitive" as const } },
        { phone: { contains: q, mode: "insensitive" as const } },
      ]
    : undefined;
  const select = { id: true, companyName: true, phone: true };
  const [clients, prospects] = await Promise.all([
    prisma.client.findMany({
      where: search ? { OR: search } : {},
      select,
      orderBy: { companyName: "asc" },
      take: 30,
    }),
    prisma.prospect.findMany({
      where: {
        ...(isManager(user.role) ? {} : { assignedToId: user.id }),
        ...(search ? { OR: search } : {}),
      },
      select,
      orderBy: { companyName: "asc" },
      take: 30,
    }),
  ]);
  return [
    ...clients.map((c) => ({ kind: "client" as const, id: c.id, name: c.companyName, phone: c.phone })),
    ...prospects.map((p) => ({ kind: "prospect" as const, id: p.id, name: p.companyName, phone: p.phone })),
  ];
}

const scheduleSchema = z.object({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Choisissez une date valide."),
  time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Choisissez une heure valide."),
  channel: z.enum(COMMERCIAL_CONTACT_CHANNELS),
  assignedToId: z.string().min(1, "Choisissez un collaborateur."),
  notes: z.string().max(5000, "Les notes sont trop longues.").optional(),
});

const createSchema = scheduleSchema.extend({
  targetKind: z.enum(["client", "prospect", "new"]),
  targetId: z.string().optional(),
  name: z.string().max(200).optional(),
  contactName: z.string().max(200).optional(),
  phone: z.string().max(50).optional(),
  email: z.string().max(200).optional(),
  sector: z.string().max(200).optional(),
  wilaya: z.string().max(200).optional(),
});

export type CreateCommercialContactInput = z.input<typeof createSchema>;
export type UpdateCommercialContactInput = z.input<typeof scheduleSchema>;

function parseSchedule(date: string, time: string): Date | null {
  const day = new Date(`${date}T00:00:00.000Z`);
  if (Number.isNaN(day.getTime()) || day.toISOString().slice(0, 10) !== date) return null;
  const result = new Date(`${date}T${time}:00+01:00`);
  return Number.isNaN(result.getTime()) ? null : result;
}

function refresh() {
  revalidatePath("/rendez-vous");
}

export async function createCalendarCommercialContact(input: CreateCommercialContactInput) {
  try {
    const user = await requireCommercialUser();
    const data = createSchema.parse(input);
    const scheduledAt = parseSchedule(data.date, data.time);
    if (!scheduledAt) return { success: false as const, error: "Choisissez une date valide." };
    const assignee = await prisma.user.findFirst({
      where: { id: data.assignedToId, isActive: true },
      select: { id: true },
    });
    if (!assignee) return { success: false as const, error: "Ce collaborateur est introuvable ou inactif." };

    let clientId: string | null = null;
    let prospectId: string | null = null;
    let createdProspectId: string | null = null;
    let name = "";
    let phone: string | null = null;

    if (data.targetKind === "client") {
      const client = data.targetId ? await prisma.client.findUnique({ where: { id: data.targetId } }) : null;
      if (!client) return { success: false as const, error: "Choisissez un client." };
      clientId = client.id;
      name = client.companyName;
      phone = client.phone;
    } else if (data.targetKind === "prospect") {
      const prospect = data.targetId
        ? await prisma.prospect.findFirst({
            where: {
              id: data.targetId,
              ...(isManager(user.role) ? {} : { assignedToId: user.id }),
            },
          })
        : null;
      if (!prospect) return { success: false as const, error: "Choisissez un prospect accessible." };
      prospectId = prospect.id;
      name = prospect.companyName;
      phone = prospect.phone;
    } else {
      name = data.name?.trim() || "";
      phone = data.phone?.trim() || "";
      const email = data.email?.trim() || "";
      if (!name || !phone) {
        return { success: false as const, error: "Indiquez le nom et le téléphone du nouveau contact." };
      }
      if (email && !z.string().email().safeParse(email).success) {
        return { success: false as const, error: "Indiquez une adresse e-mail valide." };
      }
      const duplicateWhere = {
        OR: [
          { phone },
          { companyName: { equals: name, mode: "insensitive" as const } },
        ],
      };
      const [existingProspect, existingClient] = await Promise.all([
        prisma.prospect.findFirst({ where: duplicateWhere, select: { id: true } }),
        prisma.client.findFirst({ where: duplicateWhere, select: { id: true } }),
      ]);
      if (existingProspect || existingClient) {
        return {
          success: false as const,
          error: "Un client ou un prospect existe déjà avec ce nom ou ce téléphone. Recherchez-le dans les contacts existants.",
        };
      }
      const prospect = await prisma.prospect.create({
        data: {
          companyName: name,
          contactName: data.contactName?.trim() || null,
          phone,
          email: email || null,
          sector: data.sector?.trim() || "Non renseigné",
          wilaya: data.wilaya?.trim() || "Non renseigné",
          assignedToId: assignee.id,
          createdById: user.id,
        },
      });
      prospectId = prospect.id;
      createdProspectId = prospect.id;
    }

    let contact;
    try {
      contact = await prisma.calendarCommercialContact.create({
        data: {
          clientId,
          prospectId,
          name,
          phone,
          channel: data.channel,
          scheduledAt,
          assignedToId: assignee.id,
          createdById: user.id,
          notes: data.notes?.trim() || null,
        },
      });
    } catch (error) {
      if (createdProspectId) {
        await prisma.prospect.delete({ where: { id: createdProspectId } }).catch(() => {});
      }
      throw error;
    }

    await createAuditLog({
      userId: user.id,
      action: "CREATE_COMMERCIAL_CONTACT",
      module: "APPOINTMENTS",
      entityId: contact.id,
      details: { name, scheduledAt: scheduledAt.toISOString() },
    });
    scheduleCommercialContactInvite(contact);
    refresh();
    if (createdProspectId) {
      revalidatePath("/prospection");
      revalidatePath("/base-prospects");
    }
    return { success: true as const, id: contact.id };
  } catch (error) {
    return { success: false as const, error: errorMessage(error, "Impossible d'ajouter le contact commercial.") };
  }
}

export async function updateCalendarCommercialContact(id: string, input: UpdateCommercialContactInput) {
  try {
    const user = await requireCommercialUser();
    const existing = await prisma.calendarCommercialContact.findFirst({
      where: { AND: [{ id }, visibility(user)] },
    });
    if (!existing) return { success: false as const, error: "Contact commercial introuvable." };
    const data = scheduleSchema.parse(input);
    const scheduledAt = parseSchedule(data.date, data.time);
    if (!scheduledAt) return { success: false as const, error: "Choisissez une date valide." };
    if (data.assignedToId !== existing.assignedToId) {
      const assignee = await prisma.user.findFirst({ where: { id: data.assignedToId, isActive: true } });
      if (!assignee) return { success: false as const, error: "Ce collaborateur est introuvable ou inactif." };
    }
    const updated = await prisma.calendarCommercialContact.update({
      where: { id },
      data: {
        scheduledAt,
        channel: data.channel,
        assignedToId: data.assignedToId,
        notes: data.notes?.trim() || null,
      },
    });
    scheduleCommercialContactInvite(updated, "REQUEST", existing.assignedToId);
    refresh();
    return { success: true as const };
  } catch (error) {
    return { success: false as const, error: errorMessage(error, "Impossible de modifier le contact commercial.") };
  }
}

export async function setCalendarCommercialContactCompleted(id: string, completed: boolean) {
  try {
    const user = await requireCommercialUser();
    const existing = await prisma.calendarCommercialContact.findFirst({
      where: { AND: [{ id }, visibility(user)] },
    });
    if (!existing) return { success: false as const, error: "Contact commercial introuvable." };
    await prisma.calendarCommercialContact.update({
      where: { id },
      data: { completed: Boolean(completed) },
    });
    refresh();
    return { success: true as const };
  } catch (error) {
    return { success: false as const, error: errorMessage(error, "Impossible de modifier le statut.") };
  }
}

export async function deleteCalendarCommercialContact(id: string) {
  try {
    const user = await requireCommercialUser();
    const existing = await prisma.calendarCommercialContact.findFirst({
      where: { AND: [{ id }, visibility(user)] },
    });
    if (!existing) return { success: false as const, error: "Contact commercial introuvable." };
    await prisma.calendarCommercialContact.delete({ where: { id } });
    await createAuditLog({
      userId: user.id,
      action: "DELETE_COMMERCIAL_CONTACT",
      module: "APPOINTMENTS",
      entityId: id,
      details: { name: existing.name },
    });
    scheduleCommercialContactInvite(existing, "CANCEL");
    refresh();
    return { success: true as const };
  } catch (error) {
    return { success: false as const, error: errorMessage(error, "Impossible de supprimer le contact commercial.") };
  }
}
