import React from "react";
import { redirect } from "next/navigation";
import { AppShell } from "@/components/layout/AppShell";
import { getAppointments, getPostAppointmentFollowUpsCount } from "@/actions/appointments";
import { prisma } from "@/lib/prisma";
import { AppointmentsClient } from "@/components/appointments/AppointmentsClient";
import {
  enforceDirectionPage,
  filterMeetingUsers,
  getDirectionAccess,
  getMeetingRules,
  userCanOpenDirectionPage,
} from "@/lib/directionAccess";
import { directionPageAllowed } from "@/lib/directionAccessShared";
import { getCurrentUser } from "@/lib/auth";
import { getAppointmentCalendarTasks, getCommercialAppointmentCalendarTasks } from "@/actions/production";

export default async function RendezVousPage() {
  const currentUser = await getCurrentUser();
  if (!currentUser) redirect("/login");

  let user = currentUser;
  if (currentUser.role === "SALES_REP") {
    const access = await getDirectionAccess(currentUser.id);
    const allowed =
      !access.configured ||
      directionPageAllowed("RENDEZ_VOUS", access.pageKeys) ||
      directionPageAllowed("CALENDRIER_COMMERCIAL", access.pageKeys);
    if (!allowed) redirect("/dashboard");
  } else {
    user = await enforceDirectionPage("RENDEZ_VOUS");
  }

  const [appointments, postAppointmentFollowUpsCount] = await Promise.all([
    getAppointments(),
    getPostAppointmentFollowUpsCount(),
  ]);

  const prospectsList = await prisma.prospect.findMany({
    select: { id: true, companyName: true, phone: true, sector: true, status: true },
    orderBy: { companyName: "asc" },
  });

  const clientsList = await prisma.client.findMany({
    select: { id: true, companyName: true, phone: true },
    orderBy: { companyName: "asc" },
  });

  const salesUsers = await prisma.user.findMany({
    where: { isActive: true },
    select: { id: true, name: true, role: true },
    orderBy: { name: "asc" },
  });
  const meetingRules = await getMeetingRules(user.id);
  const canMixTaskCalendar = await userCanOpenDirectionPage(user, "CALENDRIER_TACHES");
  const calendarTasks =
    user.role === "SALES_REP"
      ? await getCommercialAppointmentCalendarTasks()
      : canMixTaskCalendar
        ? await getAppointmentCalendarTasks()
        : [];

  return (
    <AppShell>
      <AppointmentsClient
        initialAppointments={appointments}
        postAppointmentFollowUpsCount={postAppointmentFollowUpsCount}
        prospectsList={prospectsList}
        clientsList={clientsList}
        salesUsers={filterMeetingUsers(salesUsers, meetingRules, meetingRules.blockedIds)}
        currentUserId={user.id}
        canCreateMeeting={meetingRules.canCreate}
        canManageCalendarTasks={canMixTaskCalendar || user.role === "SALES_REP"}
        isAdmin={user.role === "ADMIN"}
        isCommercial={user.role === "SALES_REP"}
        calendarTasks={calendarTasks}
      />
    </AppShell>
  );
}
