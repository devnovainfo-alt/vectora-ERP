import React from "react";
import { AppShell } from "@/components/layout/AppShell";
import { getFollowUps } from "@/actions/followups";
import { FollowUpsClient } from "@/components/followups/FollowUpsClient";
import { enforceDirectionPage } from "@/lib/directionAccess";

export const dynamic = "force-dynamic";
export const revalidate = 0;

async function RelancesContent({ initialTab }: { initialTab: "prospection" | "rdv" }) {
  await enforceDirectionPage("RELANCES");
  const followUps = await getFollowUps();
  return <FollowUpsClient initialData={followUps} initialTab={initialTab} />;
}

export default async function RelancesPage({
  searchParams,
}: {
  searchParams?: Promise<{ tab?: string }>;
}) {
  const resolvedParams = searchParams ? await searchParams : {};
  const initialTab = resolvedParams?.tab === "rdv" ? "rdv" : "prospection";

  return (
    <AppShell>
      <RelancesContent initialTab={initialTab} />
    </AppShell>
  );
}
