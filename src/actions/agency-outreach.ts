"use server";

import { prisma } from "@/lib/prisma";
import { requireAuth } from "@/lib/auth";
import { createAuditLog } from "@/lib/audit";
import { revalidatePath } from "next/cache";
import { loadOutreachTemplates } from "@/lib/agency-outreach";
import {
  DEFAULT_EMAIL_BODY,
  DEFAULT_EMAIL_SUBJECT,
  DEFAULT_WHATSAPP_MESSAGE,
  MAX_PRESENTATION_BYTES,
  OUTREACH_SETTINGS_KEY,
} from "@/lib/outreach-templates";

async function requireAgencyEditor() {
  const user = await requireAuth();
  if (user.role !== "ADMIN" && user.role !== "SALES_DIRECTOR") {
    throw new Error("Accès réservé à la Direction et aux Administrateurs");
  }
  return user;
}

function revalidateOutreach() {
  revalidatePath("/parametres/agence");
  revalidatePath("/prospection");
  revalidatePath("/base-prospects");
  revalidatePath("/appels");
  revalidatePath("/relances");
  revalidatePath("/rendez-vous");
}

export async function saveWhatsAppTemplateAction(message: string) {
  const user = await requireAgencyEditor();
  const whatsappMessage = message.trim();
  if (!whatsappMessage) {
    throw new Error("Le message WhatsApp standard est obligatoire.");
  }
  if (whatsappMessage.length > 8000) {
    throw new Error("Le message WhatsApp est trop long.");
  }

  const current = await loadOutreachTemplates();
  await prisma.agencyOutreachSettings.upsert({
    where: { key: OUTREACH_SETTINGS_KEY },
    create: {
      key: OUTREACH_SETTINGS_KEY,
      whatsappMessage,
      emailSubject: current.emailSubject || DEFAULT_EMAIL_SUBJECT,
      emailBody: current.emailBody || DEFAULT_EMAIL_BODY,
    },
    update: { whatsappMessage },
  });

  await createAuditLog({
    userId: user.id,
    action: "UPDATE_WHATSAPP_TEMPLATE",
    module: "SETTINGS",
    details: { length: whatsappMessage.length },
  });

  revalidateOutreach();
  return { success: true };
}

export async function saveEmailTemplateAction(subject: string, body: string) {
  const user = await requireAgencyEditor();
  const emailSubject = subject.trim();
  const emailBody = body.trim();
  if (!emailSubject) {
    throw new Error("L'objet de l'e-mail standard est obligatoire.");
  }
  if (!emailBody) {
    throw new Error("Le message e-mail standard est obligatoire.");
  }
  if (emailSubject.length > 200 || emailBody.length > 12000) {
    throw new Error("L'e-mail standard est trop long.");
  }

  const current = await loadOutreachTemplates();
  await prisma.agencyOutreachSettings.upsert({
    where: { key: OUTREACH_SETTINGS_KEY },
    create: {
      key: OUTREACH_SETTINGS_KEY,
      whatsappMessage: current.whatsappMessage || DEFAULT_WHATSAPP_MESSAGE,
      emailSubject,
      emailBody,
    },
    update: { emailSubject, emailBody },
  });

  await createAuditLog({
    userId: user.id,
    action: "UPDATE_EMAIL_TEMPLATE",
    module: "SETTINGS",
    details: { subject: emailSubject, length: emailBody.length },
  });

  revalidateOutreach();
  return { success: true };
}

export async function uploadWhatsAppPresentationAction(formData: FormData) {
  const user = await requireAgencyEditor();
  const file = formData.get("file");
  if (!(file instanceof File) || file.size === 0) {
    throw new Error("Sélectionnez un fichier PDF.");
  }
  if (file.size > MAX_PRESENTATION_BYTES) {
    throw new Error("Le fichier doit faire moins de 8 Mo.");
  }

  const filename = file.name.replace(/[^a-zA-Z0-9._-]/g, "_") || "presentation.pdf";
  if (!filename.toLowerCase().endsWith(".pdf") && file.type !== "application/pdf") {
    throw new Error("Le fichier WhatsApp doit être un PDF.");
  }

  const bytes = Buffer.from(await file.arrayBuffer());
  if (bytes.subarray(0, 4).toString("utf8") !== "%PDF") {
    throw new Error("Le fichier WhatsApp doit être un PDF valide.");
  }

  const current = await loadOutreachTemplates();
  await prisma.agencyOutreachSettings.upsert({
    where: { key: OUTREACH_SETTINGS_KEY },
    create: {
      key: OUTREACH_SETTINGS_KEY,
      whatsappMessage: current.whatsappMessage || DEFAULT_WHATSAPP_MESSAGE,
      emailSubject: current.emailSubject || DEFAULT_EMAIL_SUBJECT,
      emailBody: current.emailBody || DEFAULT_EMAIL_BODY,
      presentationFileName: filename,
      presentationMimeType: "application/pdf",
      presentationData: bytes,
      hasCustomPresentation: true,
    },
    update: {
      presentationFileName: filename,
      presentationMimeType: "application/pdf",
      presentationData: bytes,
      hasCustomPresentation: true,
    },
  });

  await createAuditLog({
    userId: user.id,
    action: "UPDATE_WHATSAPP_PRESENTATION",
    module: "SETTINGS",
    details: { filename, size: file.size },
  });

  revalidateOutreach();
  return { success: true, filename };
}
