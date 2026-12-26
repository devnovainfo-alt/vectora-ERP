import React from "react";
import { notFound, redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import { getSettingsDataAction } from "@/actions/settings";
import { ParametresClient } from "@/components/settings/ParametresClient";
import { SETTINGS_BY_SLUG } from "@/lib/settings-routes";
import { SETTINGS_DIRECTION_PAGE_KEYS } from "@/lib/constants";
import { enforceDirectionPage } from "@/lib/directionAccess";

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
  if (section === "notifications") {
    redirect("/parametres/pointages");
  }
  if (section === "roles-permissions") {
    redirect("/collaborateurs");
  }
  const meta = SETTINGS_BY_SLUG[section];
  if (!meta) {
    notFound();
  }

  const directionKey = SETTINGS_DIRECTION_PAGE_KEYS[section];
  if (directionKey) {
    await enforceDirectionPage(directionKey);
  }

  const data = await getSettingsDataAction(meta.tab);

  return (
    <ParametresClient
      users={data.users as any}
      commissionRules={data.commissionRules as any}
      auditLogs={data.auditLogs as any}
      agencyConfig={data.agencyConfig}
      outreachTemplates={data.outreachTemplates}
      attendances={data.attendances as any}
      employees={data.employees as any}
      attendanceStats={data.attendanceStats}
      registrationRequests={data.registrationRequests as any}
      initialTab={meta.tab}
      standalone
      sectionTitle={meta.title}
      sectionDescription={meta.description}
      directionAccessConfigs={(data as any).directionAccessConfigs || []}
    />
  );
}
