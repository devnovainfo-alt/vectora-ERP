import React from "react";
import { AppShell } from "@/components/layout/AppShell";
import { getRecentCalls, getCallStats } from "@/actions/calls";
import { getProspectDirectoryPageAction, searchProspectPickerAction } from "@/actions/prospects";
import { CallsClient } from "@/components/appels/CallsClient";
import { enforceDirectionPage } from "@/lib/directionAccess";
import { getCommercialFilterUsers } from "@/lib/commercial-users";

export default async function AppelsPage() {
  const user = await enforceDirectionPage("APPELS");

  const [calls, stats, calledDirectory, salesUsers, picker] = await Promise.all([
    getRecentCalls(100),
    getCallStats(),
    getProspectDirectoryPageAction({ list: "called", page: 1, pageSize: 50 }),
    getCommercialFilterUsers(),
    searchProspectPickerAction("", 60),
  ]);

  const canDelete = ["ADMIN", "SALES_DIRECTOR"].includes(user.role);

  return (
    <AppShell>
      <CallsClient
        calls={calls}
        stats={stats}
        calledProspects={calledDirectory.items}
        calledProspectsTotal={calledDirectory.total}
        prospectsList={picker.items.map((item) => ({
          id: item.id,
          companyName: item.companyName,
          phone: item.phone || "",
        }))}
        prospectsTotal={picker.total}
        salesUsers={salesUsers}
        currentUserId={user.id}
        canDelete={canDelete}
      />
    </AppShell>
  );
}
