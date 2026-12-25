import React from "react";
import { AppShell } from "@/components/layout/AppShell";
import { getFollowUps } from "@/actions/followups";
import { FollowUpsClient } from "@/components/followups/FollowUpsClient";
import { enforceDirectionPage } from "@/lib/directionAccess";

export default async function RelancesPage({
  searchParams,
}: {
  searchParams?: Promise<{ tab?: string }>;
}) {
  await enforceDirectionPage("RELANCES");

  const resolvedParams = searchParams ? await searchParams : {};
  const initialTab = resolvedParams?.tab === "rdv" ? "rdv" : "prospection";

  const followUps = await getFollowUps();

  return (
    <AppShell>
      <FollowUpsClient initialFollowUps={followUps} initialTab={initialTab} />
    </AppShell>
  );
}
