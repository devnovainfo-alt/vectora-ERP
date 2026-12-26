import React from "react";
import { redirect } from "next/navigation";
import { AppShell } from "@/components/layout/AppShell";
import { enforceDirectionPage, getDirectionAccess } from "@/lib/directionAccess";
import { directionPageAllowed } from "@/lib/directionAccessShared";
import { getTechnicianCalendarData } from "@/actions/production";
import { TechnicianCalendarClient } from "@/components/production/TechnicianCalendarClient";

export const metadata = {
  title: "Calendrier Commercial | Vectora Digital CRM",
  description: "Calendrier mensuel des tâches commerciales (relances, contacts clients, meetings).",
};

export default async function CommercialCalendarPage({
  searchParams,
}: {
  searchParams: Promise<{ month?: string; year?: string }>;
}) {
  const user = await enforceDirectionPage("CALENDRIER_COMMERCIAL");
  if (user.role === "SALES_REP") {
    const access = await getDirectionAccess(user.id);
    if (!access.configured || !directionPageAllowed("CALENDRIER_COMMERCIAL", access.pageKeys)) {
      redirect("/rendez-vous");
    }
  }

  const params = await searchParams;
  const month = params.month ? parseInt(params.month, 10) : undefined;
  const year = params.year ? parseInt(params.year, 10) : undefined;

  const data = await getTechnicianCalendarData({ month, year, domain: "COMMERCIAL" });

  return (
    <AppShell>
      <TechnicianCalendarClient
        initialTasks={data.tasks as any}
        users={data.users}
        activeClients={data.activeClients as any}
        currentUserId={data.currentUserId}
        initialMonth={data.month}
        initialYear={data.year}
        domain="COMMERCIAL"
      />
    </AppShell>
  );
}
