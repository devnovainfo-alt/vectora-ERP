import React from "react";
import { AppShell } from "@/components/layout/AppShell";
import {
  getLocalProspectionFileInfo,
  getProspectAssignmentCountsAction,
  getProspectDirectoryPageAction,
  getProspectsOverviewStats,
} from "@/actions/prospects";
import { prisma } from "@/lib/prisma";
import { ProspectsClient } from "@/components/prospection/ProspectsClient";
import { enforceDirectionPage } from "@/lib/directionAccess";

export const dynamic = "force-dynamic";
export const revalidate = 0;

interface ProspectionPageProps {
  searchParams?: Promise<{ search?: string }>;
}

export default async function ProspectionPage({ searchParams }: ProspectionPageProps) {
  const user = await enforceDirectionPage("PROSPECTION");

  const resolvedParams = searchParams ? await searchParams : {};
  const hasSearch = Boolean(resolvedParams.search);
  const listQuery = hasSearch
    ? { list: "prospection" as const, search: resolvedParams.search, isGlobalView: true }
    : { list: "prospection" as const, onlyVirgin: true };

  const [directory, assignmentCounts, overviewStats, localFileInfo, salesUsers] = await Promise.all([
    getProspectDirectoryPageAction({ ...listQuery, page: 1, pageSize: 50 }),
    getProspectAssignmentCountsAction(listQuery),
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
      <ProspectsClient
        initialProspects={directory.items}
        initialTotal={directory.total}
        assignmentCounts={assignmentCounts.counts}
        salesUsers={salesUsers}
        currentUserId={user.id}
        canDelete={canDelete}
        localFileInfo={localFileInfo}
        overviewStats={overviewStats}
        initialSearch={resolvedParams.search || ""}
      />
    </AppShell>
  );
}
