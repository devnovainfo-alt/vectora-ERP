import fs from "fs/promises";
import path from "path";
import { prisma } from "@/lib/prisma";
import {
  DEFAULT_OUTREACH_TEMPLATES,
  OUTREACH_SETTINGS_KEY,
  type OutreachTemplates,
} from "@/lib/outreach-templates";

const DEFAULT_PRESENTATION_PATH = path.join(process.cwd(), "assets", "presentation-vectora-digital.pdf");

export async function loadOutreachTemplates(): Promise<OutreachTemplates> {
  try {
    const row = await prisma.agencyOutreachSettings.findUnique({
      where: { key: OUTREACH_SETTINGS_KEY },
      select: {
        whatsappMessage: true,
        emailSubject: true,
        emailBody: true,
        presentationFileName: true,
        hasCustomPresentation: true,
      },
    });

    if (!row) return DEFAULT_OUTREACH_TEMPLATES;

    return {
      whatsappMessage: row.whatsappMessage || DEFAULT_OUTREACH_TEMPLATES.whatsappMessage,
      emailSubject: row.emailSubject || DEFAULT_OUTREACH_TEMPLATES.emailSubject,
      emailBody: row.emailBody || DEFAULT_OUTREACH_TEMPLATES.emailBody,
      presentationFileName: row.presentationFileName || DEFAULT_OUTREACH_TEMPLATES.presentationFileName,
      hasCustomPresentation: row.hasCustomPresentation,
    };
  } catch {
    return DEFAULT_OUTREACH_TEMPLATES;
  }
}

export async function loadPresentationFile(): Promise<{
  filename: string;
  contentType: string;
  content: Buffer;
} | null> {
  try {
    const row = await prisma.agencyOutreachSettings.findUnique({
      where: { key: OUTREACH_SETTINGS_KEY },
      select: {
        presentationFileName: true,
        presentationMimeType: true,
        presentationData: true,
      },
    });

    if (row?.presentationData && row.presentationData.length > 0) {
      return {
        filename: row.presentationFileName || DEFAULT_OUTREACH_TEMPLATES.presentationFileName,
        contentType: row.presentationMimeType || "application/pdf",
        content: Buffer.from(row.presentationData),
      };
    }
  } catch {
    // Fall back to the bundled presentation.
  }

  try {
    const content = await fs.readFile(DEFAULT_PRESENTATION_PATH);
    return {
      filename: DEFAULT_OUTREACH_TEMPLATES.presentationFileName,
      contentType: "application/pdf",
      content,
    };
  } catch {
    return null;
  }
}
