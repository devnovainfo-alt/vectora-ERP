import React from "react";
import { redirect } from "next/navigation";
import { AppShell } from "@/components/layout/AppShell";
import { getAppointments, getPostAppointmentFollowUpsCount } from "@/actions/appointments";
import { prisma } from "@/lib/prisma";
import { AppointmentsClient } from "@/components/appointments/AppointmentsClient";
import { getMeetingRules } from "@/lib/directionAccess";
import { getUnifiedCalendarAccess } from "@/lib/unifiedCalendarAccess";
import { getCurrentUser } from "@/lib/auth";
import { getAppointmentCalendarTasks } from "@/actions/production";
import { getCalendarCommercialContacts } from "@/actions/calendarCommercialContacts";
import { searchProspectPickerAction } from "@/actions/prospects";

export default async function RendezVousPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");

  const access = await getUnifiedCalendarAccess(user);
  if (!access.any) redirect("/dashboard");

  const [
    appointments,
    postAppointmentFollowUpsCount,
    picker,
    clientsList,
    salesUsers,
    meetingRules,
    calendarTasks,
    commercialContacts,
  ] = await Promise.all([
    access.appointments ? getAppointments() : getAppointments({ userId: user.id }),
    getPostAppointmentFollowUpsCount(),
    access.appointments ? searchProspectPickerAction("", 60) : Promise.resolve({ items: [], total: 0 }),
    prisma.client.findMany({
      select: { id: true, companyName: true, phone: true },
      orderBy: { companyName: "asc" },
    }),
    prisma.user.findMany({
      where: { isActive: true },
      select: { id: true, name: true, role: true },
      orderBy: { name: "asc" },
    }),
    getMeetingRules(user.id),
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
        canCreateMeeting={access.appointments && meetingRules.canCreate}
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
