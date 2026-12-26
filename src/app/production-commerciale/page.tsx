import React from "react";
import { AppShell } from "@/components/layout/AppShell";
import { enforceDirectionPage } from "@/lib/directionAccess";
import { getCommercialDeskData } from "@/actions/commercialDesk";
import { CommercialSalesDesk } from "@/components/production/CommercialSalesDesk";

export default async function ProductionCommercialePage() {
  await enforceDirectionPage("PRODUCTION_COMMERCIALE");

  const desk = await getCommercialDeskData();

  return (
    <AppShell>
      <CommercialSalesDesk
        prospects={desk.prospects}
        clients={desk.clients}
        followUps={desk.followUps}
        tasks={desk.tasks}
      />
    </AppShell>
  );
}
