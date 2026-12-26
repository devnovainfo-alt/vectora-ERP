import React from "react";
import { AppShell } from "@/components/layout/AppShell";
import { getDashboardMetrics } from "@/actions/dashboard";
import { CommercialDashboard } from "@/components/dashboard/CommercialDashboard";
import { TechnicianDashboard } from "@/components/dashboard/TechnicianDashboard";
import { ExecutiveDashboard } from "@/components/dashboard/ExecutiveDashboard";
import { enforceDirectionPage, getAllowedDirectionHrefs, getDirectionAccess, userCanOpenDirectionPage } from "@/lib/directionAccess";
import { DashboardOffersProvider } from "@/components/common/OffersCatalogModal";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export default async function DashboardPage() {
  const user = await enforceDirectionPage("DASHBOARD");

  const metricsPromise = getDashboardMetrics();
  const allowedHrefsPromise = getAllowedDirectionHrefs(user);

  let metrics;
  try {
    metrics = await metricsPromise;
  } catch (err: any) {
    console.error("Dashboard metrics error:", err);
    metrics = {
      role: user.role,
      isCommercial: user.role === "SALES_REP" || (user.role as any) === "COMMERCIAL",
      isTechnician: user.role === "TECH_LEAD" || user.role === "DEVELOPER" || user.role === "DESIGNER",
      isAdmin: user.role === "ADMIN" || user.role === "SALES_DIRECTOR",
      myMonthlyGoals: [],
      allTeamGoals: [],
      totalProspects: 0,
      virginProspects: 0,
      newProspects: 0,
      interestedProspects: 0,
      convertedProspects: 0,
      callsToday: 0,
      totalCalls: 0,
      upcomingAppointments: 0,
      activeClients: 0,
      signedClients: 0,
      totalContractValue: 0,
      totalCollected: 0,
      balanceRemaining: 0,
      conversionRate: 0,
      recentActivities: [],
      salesReps: [],
    };
  }

  const allowedHrefs = await allowedHrefsPromise;
  const access = await getDirectionAccess(user.id);
  const canCreateClient =
    (access.configured || user.role === "ADMIN" || user.role === "SALES_DIRECTOR") &&
    (await userCanOpenDirectionPage(user, "CLIENTS"));

  return (
    <AppShell>
      <DashboardOffersProvider canCreateClient={canCreateClient}>
        {metrics.isCommercial ? (
          <CommercialDashboard metrics={metrics} userName={user.name} allowedHrefs={allowedHrefs} />
        ) : metrics.isTechnician ? (
          <TechnicianDashboard metrics={metrics} userName={user.name} />
        ) : (
          <ExecutiveDashboard metrics={metrics} userName={user.name} />
        )}
      </DashboardOffersProvider>
    </AppShell>
  );
}
