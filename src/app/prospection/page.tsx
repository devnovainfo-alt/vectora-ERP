import React from "react";
import Link from "next/link";
import { AppShell } from "@/components/layout/AppShell";
import {
  getLocalProspectionFileInfo,
  getProspectAssignmentCountsAction,
  getProspectDirectoryPageAction,
  getProspectsOverviewStats,
} from "@/actions/prospects";
import { getProspectsReturnedFromRelances } from "@/actions/relances-prospection";
import { ProspectsClient } from "@/components/prospection/ProspectsClient";
import { enforceDirectionPage } from "@/lib/directionAccess";
import { getCommercialFilterUsers } from "@/lib/commercial-users";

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

  const [directory, assignmentCounts, overviewStats, localFileInfo, salesUsers, returnedProspects] = await Promise.all([
    getProspectDirectoryPageAction({ ...listQuery, page: 1, pageSize: 50 }),
    getProspectAssignmentCountsAction(listQuery),
    getProspectsOverviewStats(),
    getLocalProspectionFileInfo(),
    getCommercialFilterUsers(),
    getProspectsReturnedFromRelances(),
  ]);

  const canDelete = ["ADMIN", "SALES_DIRECTOR"].includes(user.role);

  return (
    <AppShell>
      {returnedProspects.length > 0 && (
        <div className="mb-4 rounded-2xl border border-blue-500/30 bg-blue-950/20 p-4 space-y-2">
          <h2 className="text-sm font-bold text-blue-200">Retournés depuis Relances</h2>
          <p className="text-[11px] text-neutral-400">
            Ces prospects ont quitté la liste active des relances. Ouvrez leur fiche ici, même s&apos;ils ne sont plus vierges.
          </p>
          <div className="flex flex-wrap gap-2">
            {returnedProspects.map((prospect) => (
              <Link
                key={prospect.id}
                href={`/prospection?search=${encodeURIComponent(prospect.companyName)}`}
                className="px-3 py-1.5 rounded-xl border border-blue-500/30 bg-neutral-950 text-xs text-neutral-100 hover:border-blue-400"
              >
                {prospect.companyName}
                {prospect.phone ? ` · ${prospect.phone}` : ""}
              </Link>
            ))}
          </div>
        </div>
      )}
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
