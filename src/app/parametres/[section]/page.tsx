import React from "react";
import { notFound, redirect } from "next/navigation";
import { AppShell } from "@/components/layout/AppShell";
import { getCurrentUser } from "@/lib/auth";
import { getSettingsDataAction } from "@/actions/settings";
import { ParametresClient } from "@/components/settings/ParametresClient";
import { SETTINGS_BY_SLUG } from "@/lib/settings-routes";

export default async function ParametresSectionPage({
  params,
}: {
  params: Promise<{ section: string }>;
}) {
  const user = await getCurrentUser();
  if (!user) redirect("/login");

  // Restrictions RBAC : Seuls ADMIN et SALES_DIRECTOR
  if (user.role !== "ADMIN" && user.role !== "SALES_DIRECTOR") {
    redirect("/dashboard");
  }

  const { section } = await params;
  const meta = SETTINGS_BY_SLUG[section];
  if (!meta) {
    notFound();
  }

  const data = await getSettingsDataAction();

  return (
    <AppShell>
      <ParametresClient
        users={data.users as any}
        commissionRules={data.commissionRules as any}
        auditLogs={data.auditLogs as any}
        agencyConfig={data.agencyConfig}
        attendances={data.attendances as any}
        employees={data.employees}
        attendanceStats={data.attendanceStats}
        registrationRequests={data.registrationRequests as any}
        initialTab={meta.tab}
        standalone
        sectionTitle={meta.title}
        sectionDescription={meta.description}
        notificationRoutings={(data as any).notificationRoutings || []}
        notificationRoutingDefaults={(data as any).notificationRoutingDefaults}
        directionAccessConfigs={(data as any).directionAccessConfigs || []}
      />
    </AppShell>
  );
}
