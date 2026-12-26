import { prisma } from "@/lib/prisma";
import { sendEmail } from "@/lib/email";
import { buildAppointmentInviteIcs, DEFAULT_CALENDAR_ATTENDEES } from "@/lib/googleCalendar";

function organizerEmail() {
  const from = process.env.SMTP_FROM?.trim() || "";
  const match = from.match(/<([^>]+)>/);
  return (match ? match[1] : process.env.SMTP_USER?.trim() || "agenda@vectora.local").trim();
}

export async function syncAppointmentCalendarInvite(
  appointmentId: string,
  method: "REQUEST" | "CANCEL" = "REQUEST"
) {
  const appointment = await prisma.appointment.findUnique({
    where: { id: appointmentId },
    include: {
      user: { select: { name: true, email: true } },
      prospect: { select: { companyName: true, email: true, phone: true } },
      client: { select: { companyName: true, email: true, phone: true } },
    },
  });
  if (!appointment) return { sent: false };

  const collaborators = await prisma.user.findMany({
    where: { isActive: true },
    select: { email: true },
  });

  const attendees = Array.from(
    new Set(
      [
        ...collaborators.map((user) => user.email),
        ...DEFAULT_CALENDAR_ATTENDEES,
        appointment.user?.email,
        appointment.prospect?.email,
        appointment.client?.email,
      ]
        .filter((email): email is string => Boolean(email?.trim()))
        .map((email) => email.trim().toLowerCase())
    )
  );

  if (attendees.length === 0) return { sent: false };

  const targetName = appointment.prospect?.companyName || appointment.client?.companyName || null;
  const title = targetName ? `[RDV CRM] ${appointment.title} — ${targetName}` : `[RDV CRM] ${appointment.title}`;
  const description = [
    targetName ? `Contact : ${targetName}` : "",
    appointment.prospect?.phone || appointment.client?.phone
      ? `Téléphone : ${appointment.prospect?.phone || appointment.client?.phone}`
      : "",
    appointment.user?.name ? `Assigné : ${appointment.user.name}` : "",
    appointment.notes ? `Notes : ${appointment.notes}` : "",
    "Rendez-vous créé dans le CRM Vectora Digital",
  ]
    .filter(Boolean)
    .join("\n");

  const ics = buildAppointmentInviteIcs({
    appointmentId: appointment.id,
    title,
    startTime: appointment.startTime,
    endTime: appointment.endTime,
    location: appointment.location,
    description,
    attendees,
    organizerEmail: organizerEmail(),
    method,
    sequence: Math.max(0, Math.floor(appointment.updatedAt.getTime() / 1000) % 100000),
  });

  const when = appointment.startTime.toLocaleString("fr-FR");
  const subject =
    method === "CANCEL"
      ? `Rendez-vous annulé : ${appointment.title}`
      : `Rendez-vous planifié : ${appointment.title} — ${when}`;

  const result = await sendEmail({
    to: attendees.join(", "),
    subject,
    text:
      method === "CANCEL"
        ? `Le rendez-vous « ${appointment.title} » a été annulé dans le CRM.`
        : `Le rendez-vous « ${appointment.title} » est planifié le ${when}. L'invitation Google Agenda est jointe.`,
    html:
      method === "CANCEL"
        ? `<p>Le rendez-vous <strong>${appointment.title}</strong> a été annulé dans le CRM.</p>`
        : `<p>Le rendez-vous <strong>${appointment.title}</strong> est planifié le <strong>${when}</strong>.</p><p>L'invitation Google Agenda est jointe à cet e-mail.</p>`,
    icalEvent: { method, content: ics },
  });

  return { sent: Boolean(result.success && !result.simulated && !result.skipped) };
}
