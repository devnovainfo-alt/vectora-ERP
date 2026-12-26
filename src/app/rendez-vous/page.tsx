import React from "react";
import { redirect } from "next/navigation";
import { AppShell } from "@/components/layout/AppShell";
import { getAppointments, getPostAppointmentFollowUpsCount } from "@/actions/appointments";
import { prisma } from "@/lib/prisma";
import { AppointmentsClient } from "@/components/appointments/AppointmentsClient";
import { getUnifiedCalendarAccess } from "@/lib/unifiedCalendarAccess";
import { catchUpWeeklyPublications } from "@/lib/weeklyPublicationsServer";
import { getCurrentUser } from "@/lib/auth";
import { getAppointmentCalendarTasks } from "@/actions/production";
import { getCalendarCommercialContacts } from "@/actions/calendarCommercialContacts";
import { searchProspectPickerAction } from "@/actions/prospects";

export default async function RendezVousPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");

  const access = await getUnifiedCalendarAccess(user);
  if (!access.any) redirect("/dashboard");
  if (access.technical) await catchUpWeeklyPublications();

  const [
    appointments,
    postAppointmentFollowUpsCount,
    picker,
    clientsList,
    salesUsers,
    calendarTasks,
    commercialContacts,
  ] = await Promise.all([
    access.appointments ? getAppointments() : getAppointments({ userId: user.id }),
    getPostAppointmentFollowUpsCount(),
    searchProspectPickerAction("", 60),
    prisma.client.findMany({
      select: { id: true, companyName: true, phone: true },
      orderBy: { companyName: "asc" },
    }),
    prisma.user.findMany({
      where: { isActive: true },
      select: { id: true, name: true, role: true },
      orderBy: { name: "asc" },
    }),
    getAppointmentCalendarTasks(),
    getCalendarCommercialContacts(),
  ]);

  return (
    <AppShell>
      <AppointmentsClient
        initialAppointments={appointments}
        postAppointmentFollowUpsCount={postAppointmentFollowUpsCount}
        prospectsList={picker.items}
        prospectsTotal={picker.total}
        clientsList={clientsList}
        salesUsers={salesUsers}
        currentUserId={user.id}
        canCreateMeeting={access.any}
        canManageCalendarTasks={access.technical || access.commercial}
        calendarTaskDomains={[
          ...(access.technical ? ["TECH" as const] : []),
          ...(access.commercial ? ["COMMERCIAL" as const] : []),
        ]}
        isAdmin={user.role === "ADMIN"}
        isCommercial={user.role === "SALES_REP"}
        calendarTasks={calendarTasks}
        canManageCommercialContacts={access.commercial}
        initialCommercialContacts={commercialContacts}
      />
    </AppShell>
  );
}
