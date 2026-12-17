"use server";

import { requireAuth } from "@/lib/auth";
import { sendEmail } from "@/lib/email";
import { logActivityAction } from "@/actions/activities";
import { updateProspectField } from "@/actions/prospects";
import path from "path";
import fs from "fs";

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export async function sendProspectPresentationEmailAction(params: {
  prospectId: string;
  companyName: string;
  contactName?: string | null;
  to: string;
  subject: string;
  body: string;
}) {
  const user = await requireAuth();

  const to = (params.to || "").trim();
  if (!to || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to)) {
    return { success: false as const, error: "Adresse e-mail destinataire invalide." };
  }

  const subject = (params.subject || "").trim() || `Vectora Digital — Présentation de nos services pour ${params.companyName}`;
  const body = (params.body || "").trim();
  if (!body) {
    return { success: false as const, error: "Le message est vide." };
  }

  // Resolve PDF attachment
  const pdfPath = path.join(process.cwd(), "public", "presentation-vectora-digital.pdf");
  const attachments: { filename: string; path: string; contentType: string }[] = [];
  if (fs.existsSync(pdfPath)) {
    attachments.push({
      filename: "Presentation-Vectora-Digital.pdf",
      path: pdfPath,
      contentType: "application/pdf",
    });
  }

  const safeBodyHtml = escapeHtml(body).replace(/\n/g, "<br>");

  const html = `
<!DOCTYPE html>
<html lang="fr">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1.0"></head>
<body style="margin:0;padding:0;background-color:#f5f7fb;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#1f2937;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="background-color:#f5f7fb;padding:24px 12px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="max-width:680px;background-color:#ffffff;border:1px solid #e5e7eb;border-radius:16px;overflow:hidden;">
          <tr>
            <td style="padding:24px 28px;background:linear-gradient(135deg,#0f172a,#1e3a8a);color:#ffffff;">
              <div style="font-size:20px;font-weight:800;letter-spacing:0.3px;">VECTORA DIGITAL</div>
              <div style="font-size:12px;opacity:0.9;margin-top:4px;">Stratégie digitale | Communication | Développement web</div>
            </td>
          </tr>
          <tr>
            <td style="padding:28px;font-size:14px;line-height:1.75;color:#334155;">
              ${safeBodyHtml}
            </td>
          </tr>
          <tr>
            <td style="padding:18px 28px;background-color:#f8fafc;border-top:1px solid #e5e7eb;font-size:12px;color:#64748b;">
              <div><strong style="color:#0f172a;">Vectora Digital</strong> — Stratégie digitale | Communication | Développement web</div>
              <div style="margin-top:4px;"><a href="https://vectora-portfolio.vercel.app/" style="color:#2563eb;text-decoration:none;">https://vectora-portfolio.vercel.app/</a></div>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`.trim();

  const result = await sendEmail({
    to,
    subject,
    html,
    text: body,
    attachments,
  });

  // Save email on prospect if changed
  try {
    await updateProspectField(params.prospectId, "email", to);
  } catch {
    // non-blocking
  }

  // Log activity
  try {
    await logActivityAction({
      action: "SEND_DIRECT_PRESENTATION_EMAIL",
      module: "COMMUNICATION",
      entityId: params.prospectId,
      details: {
        title: "Email de présentation envoyé (envoi direct)",
        description: `Email de présentation Vectora Digital envoyé à ${params.companyName} (${to})${attachments.length ? " avec la présentation PDF en pièce jointe" : ""}.`,
        prospectId: params.prospectId,
        prospectName: params.companyName,
        recipientEmail: to,
        subject,
        sentBy: user.name,
        hasAttachment: attachments.length > 0,
        simulated: (result as any).simulated ?? false,
      },
    });
  } catch {
    // non-blocking
  }

  return {
    success: result.success,
    simulated: (result as any).simulated ?? false,
    attachmentIncluded: attachments.length > 0,
    error: result.success ? undefined : "L'envoi de l'e-mail a échoué. Vérifiez la configuration SMTP.",
  };
}
