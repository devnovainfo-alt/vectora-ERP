import { after } from "next/server";
import type { CalendarCommercialContact } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { sendEmail } from "@/lib/email";
import { buildAppointmentInviteIcs, DEFAULT_CALENDAR_ATTENDEES } from "@/lib/googleCalendar";

let queue: Promise<void> = Promise.resolve();

async function send(contact: CalendarCommercialContact, method: "REQUEST" | "CANCEL", previousAssigneeId?: string) {
  try {
    const users = await prisma.user.findMany({
      where: { id: { in: [contact.assignedToId, ...(previousAssigneeId ? [previousAssigneeId] : [])] } },
      select: { id: true, name: true, email: true },
    });
    const assignee = users.find((u) => u.id === contact.assignedToId);
    const from = process.env.SMTP_FROM?.trim() || "";
    const organizer = from.match(/<([^>]+)>/)?.[1] || process.env.SMTP_USER?.trim() || "agenda@vectora.local";

    const deliver = async (emails: (string | null | undefined)[], deliveryMethod: "REQUEST" | "CANCEL") => {
      const attendees = Array.from(
        new Set(emails.filter((e): e is string => Boolean(e?.trim())).map((e) => e.trim().toLowerCase()))
      );
      if (!attendees.length) return;
      const title = `[Contact commercial] ${contact.name}`;
      const description = [
        `Moyen de contact : ${contact.channel}`,
        contact.phone ? `Téléphone : ${contact.phone}` : "",
        assignee ? `Collaborateur : ${assignee.name}` : "",
        contact.notes || "",
      ].filter(Boolean).join("\n");
      const ics = buildAppointmentInviteIcs({
        appointmentId: `contact-${contact.id}`,
        title,
        startTime: contact.scheduledAt,
        endTime: new Date(contact.scheduledAt.getTime() + 30 * 60000),
        description,
        attendees,
        organizerEmail: organizer,
        method: deliveryMethod,
        sequence: Math.floor(Date.now() / 1000),
      });
      const subject =
        deliveryMethod === "CANCEL"
          ? `Contact commercial annulé : ${contact.name}`
          : `Contact commercial programmé : ${contact.name}`;
      const text = `${subject}\n${contact.scheduledAt.toLocaleString("fr-FR", { timeZone: "Africa/Algiers" })}\n${description}`;
      const escaped = text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/\n/g, "<br>");
      await sendEmail({
        to: attendees.join(", "),
        subject: subject.replace(/[\r\n]+/g, " "),
        text,
        html: `<p>${escaped}</p>`,
        icalEvent: { method: deliveryMethod, content: ics },
      });
    };

    const recipients = [...DEFAULT_CALENDAR_ATTENDEES, assignee?.email];
    await deliver(recipients, method);
    if (method === "REQUEST" && previousAssigneeId && previousAssigneeId !== contact.assignedToId) {
      const previous = users.find((u) => u.id === previousAssigneeId)?.email?.trim().toLowerCase();
      if (previous && !recipients.some((e) => e?.trim().toLowerCase() === previous)) {
        await deliver([previous], "CANCEL");
      }
    }
  } catch (error) {
    console.warn("Invitation du contact commercial non envoyée :", error);
  }
}

export function scheduleCommercialContactInvite(
  contact: CalendarCommercialContact,
  method: "REQUEST" | "CANCEL" = "REQUEST",
  previousAssigneeId?: string
) {
  const run = () => {
    queue = queue.then(() => send(contact, method, previousAssigneeId));
    return queue;
  };
  try {
    after(run);
  } catch {
    void run();
  }
}
