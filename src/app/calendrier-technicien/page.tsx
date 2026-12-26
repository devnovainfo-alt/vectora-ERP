import React from "react";
import { AppShell } from "@/components/layout/AppShell";
import { enforceDirectionPage, userCanOpenDirectionPage } from "@/lib/directionAccess";
import { getTechnicianCalendarData } from "@/actions/production";
import { getAppointments } from "@/actions/appointments";
import { TechnicianCalendarClient } from "@/components/production/TechnicianCalendarClient";

export const metadata = {
  title: "Calendrier Tâches Technicien | Vectora Digital CRM",
  description: "Calendrier mensuel des tâches de production issues des packs signés et en préparation.",
};

export default async function TechnicianCalendarPage({
  searchParams,
}: {
  searchParams: Promise<{ month?: string; year?: string }>;
}) {
  const user = await enforceDirectionPage("CALENDRIER_TACHES");

  const params = await searchParams;
  const month = params.month ? parseInt(params.month, 10) : undefined;
  const year = params.year ? parseInt(params.year, 10) : undefined;

  const data = await getTechnicianCalendarData({ month, year, domain: "TECH" });
  const canMixAppointments = await userCanOpenDirectionPage(user, "RENDEZ_VOUS");
  const appointments = canMixAppointments
    ? await getAppointments()
    : await getAppointments({ userId: user.id });

  return (
    <AppShell>
      <TechnicianCalendarClient
        initialTasks={data.tasks as any}
        users={data.users}
        activeClients={data.activeClients as any}
        currentUserId={data.currentUserId}
        initialMonth={data.month}
        initialYear={data.year}
        domain="TECH"
        appointments={appointments.map((appointment) => ({
          id: appointment.id,
          title: appointment.title,
          startTime: new Date(appointment.startTime).toISOString(),
          clientName: appointment.client?.companyName || appointment.prospect?.companyName || null,
        }))}
      />
    </AppShell>
  );
}
