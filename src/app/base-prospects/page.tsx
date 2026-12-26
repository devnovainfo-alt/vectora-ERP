import React from "react";
import { AppShell } from "@/components/layout/AppShell";
import {
  getBaseProspectCategoryCountsAction,
  getLocalProspectionFileInfo,
  getProspectDirectoryPageAction,
  getProspectsOverviewStats,
} from "@/actions/prospects";
import { prisma } from "@/lib/prisma";
import { BaseProspectsClient } from "@/components/prospection/BaseProspectsClient";
import { enforceDirectionPage } from "@/lib/directionAccess";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export const metadata = {
  title: "Base de Données Globale des Prospects | Vectora Digital CRM",
  description: "Répertoire centralisé et complet de tous les prospects du CRM.",
};

export default async function BaseProspectsPage() {
  const user = await enforceDirectionPage("BASE_PROSPECTS");

  const [directory, categoryCounts, overviewStats, localFileInfo, salesUsers] = await Promise.all([
    getProspectDirectoryPageAction({
      list: "base",
      isGlobalView: true,
      page: 1,
      pageSize: 50,
    }),
    getBaseProspectCategoryCountsAction(),
    getProspectsOverviewStats(),
    getLocalProspectionFileInfo(),
    prisma.user.findMany({
      where: { isActive: true, role: { in: ["ADMIN", "SALES_DIRECTOR", "SALES_REP"] } },
      select: { id: true, name: true },
      orderBy: { name: "asc" },
    }),
  ]);

  const canDelete = ["ADMIN", "SALES_DIRECTOR"].includes(user.role);

  return (
    <AppShell>
      <BaseProspectsClient
        initialProspects={directory.items}
        initialTotal={directory.total}
        categoryCounts={categoryCounts}
        overviewStats={overviewStats}
        salesUsers={salesUsers}
        currentUserId={user.id}
        canDelete={canDelete}
        localFileInfo={localFileInfo}
      />
    </AppShell>
  );
}
