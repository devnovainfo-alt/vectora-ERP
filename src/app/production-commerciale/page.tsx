import React from "react";
import { AppShell } from "@/components/layout/AppShell";
import { getProductionKanban, getProductionTaskTemplates } from "@/actions/production";
import { ProductionKanbanView } from "@/components/production/ProductionKanbanView";
import { prisma } from "@/lib/prisma";
import { enforceDirectionPage } from "@/lib/directionAccess";
import { getCommercialDeskData } from "@/actions/commercialDesk";
import { CommercialSalesDesk } from "@/components/production/CommercialSalesDesk";

export default async function ProductionCommercialePage() {
  const user = await enforceDirectionPage("PRODUCTION_COMMERCIALE");

  const [data, templates, desk] = await Promise.all([
    getProductionKanban({ domain: "COMMERCIAL" }),
    getProductionTaskTemplates(),
    getCommercialDeskData(),
  ]);

  const clients = await prisma.client.findMany({
    select: {
      id: true,
      companyName: true,
      brandName: true,
    },
    orderBy: { companyName: "asc" },
  });

  const users = await prisma.user.findMany({
    where: { isActive: true },
    select: {
      id: true,
      name: true,
      role: true,
    },
    orderBy: { name: "asc" },
  });

  return (
    <AppShell>
      <div className="space-y-6">
        <CommercialSalesDesk
          prospects={desk.prospects}
          clients={desk.clients}
          followUps={desk.followUps}
          tasks={desk.tasks}
        />
        <ProductionKanbanView
          initialData={data as any}
          initialTemplates={templates}
          projects={[]}
          clients={clients}
          users={users}
          currentUserId={user?.id}
          currentUserRole={user?.role}
          currentUserName={user?.name}
          domain="COMMERCIAL"
        />
      </div>
    </AppShell>
  );
}
