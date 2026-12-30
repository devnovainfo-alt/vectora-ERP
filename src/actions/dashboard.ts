"use server";

import { prisma } from "@/lib/prisma";
import { taskAssignedTo } from "@/lib/taskAssignees";
import { requireAuth } from "@/lib/auth";
import { ProspectStatus, ClientStatus, TaskStatus, TaskPriority } from "@prisma/client";
import {
  ensureEmployeeProfile,
  getUserMonthlyGoals,
  syncAllGoalsForMonth,
  type MonthlyGoalDisplay,
} from "@/lib/goals-sync";
import { NON_RELANCE_APPOINTMENT_WHERE } from "@/lib/appointment-filters";

export interface DashboardMetricsResult {
  role: string;
  isCommercial: boolean;
  isTechnician: boolean;
  isAdmin: boolean;

  // Objectifs Mensuels synchronisés en direct
  myMonthlyGoals: MonthlyGoalDisplay[];
  allTeamGoals?: MonthlyGoalDisplay[];

  // Données Communes & Direction
  totalProspects: number;
  virginProspects: number;
  newProspects: number;
  interestedProspects: number;
  convertedProspects: number;
  callsToday: number;
  totalCalls: number;
  upcomingAppointments: number;
  activeClients: number;
  signedClients: number;
  totalContractValue: number;
  totalCollected: number;
  balanceRemaining: number;
  conversionRate: number;
  recentActivities: any[];
  salesReps: any[];

  // Données Spécifiques Administrateur (Pilotage Exécutif & Alertes)
  adminData?: {
    totalEmployees: number;
    activeProjectsCount: number;
    pendingTasksUrgentCount: number;
    overdueInvoicesCount: number;
    overdueInvoicesAmount: number;
    pipelineBreakdown: {
      newCount: number;
      contactedCount: number;
      interestedCount: number;
      meetingScheduledCount: number;
      proposalSentCount: number;
      convertedCount: number;
    };
    criticalAlerts: Array<{
      id: string;
      type: "INVOICE" | "TASK" | "ATTENDANCE" | "SUBSCRIPTION";
      title: string;
      subtitle: string;
      severity: "URGENT" | "WARNING" | "INFO";
      link: string;
    }>;
    recentUrgentTasks: Array<{
      id: string;
      title: string;
      priority: string;
      projectName: string;
      clientName: string;
      dueDate?: string | null;
    }>;
    attendanceTodayStats: {
      present: number;
      late: number;
      absent: number;
      total: number;
    };
  };

  // Données Spécifiques Commercial
  commercialData?: {
    myProspectsCount: number;
    myNewProspectsCount: number;
    myInterestedProspectsCount: number;
    myConvertedProspectsCount: number;
    myCallsToday: number;
    myCallsTotal: number;
    myUpcomingAppointmentsCount: number;
    myPendingFollowUpsCount: number;
    myDueFollowUpsCount: number;
    myActiveClientsCount: number;
    myConversionRate: number;
    upcomingAppointmentsList: Array<{
      id: string;
      title: string;
      startTime: string;
      type: string;
      contactName?: string | null;
      companyName?: string | null;
      phone?: string | null;
      notes?: string | null;
    }>;
    pendingFollowUpsList: Array<{
      id: string;
      stepNumber: number;
      scheduledAt: string;
      contactName?: string | null;
      companyName?: string | null;
      phone?: string | null;
      notes?: string | null;
    }>;
    recentProspectsList: Array<{
      id: string;
      companyName: string;
      contactName?: string | null;
      phone?: string | null;
      wilaya?: string | null;
      sector?: string | null;
      status: string;
      callStatus?: string | null;
      updatedAt: string;
    }>;
  };

  // Données Spécifiques Technicien
  technicianData?: {
    tasksInProgressCount: number;
    tasksTodoCount: number;
    tasksUrgentCount: number;
    tasksCompletedCount: number;
    activeProjectsCount: number;
    activeSubscriptionsCount: number;
    urgentTasksList: Array<{
      id: string;
      title: string;
      description?: string | null;
      status: string;
      priority: string;
      dueDate?: string | null;
      projectName: string;
      clientName: string;
      clientId: string;
      prospectProjectId?: string | null;
    }>;
    activeProjectsList: Array<{
      id: string;
      name: string;
      code: string;
      clientName: string;
      status: string;
      totalTasks: number;
      completedTasks: number;
      deadline?: string | null;
    }>;
    activeSubscriptionsList: Array<{
      id: string;
      companyName: string;
      brandName?: string | null;
      offerType: string;
      wilaya?: string | null;
      sector?: string | null;
      updatedAt: string;
    }>;
  };
}

async function loadSalesRepLeaderboard() {
  const reps = await prisma.user.findMany({
    where: { role: { in: ["SALES_REP", "SALES_DIRECTOR"] }, isActive: true },
    select: { id: true, name: true },
  });
  const ids = reps.map((rep) => rep.id);
  if (ids.length === 0) return [];

  const [prospectGroups, callGroups, appointmentGroups, clientGroups] = await Promise.all([
    prisma.prospect.groupBy({
      by: ["assignedToId"],
      where: { assignedToId: { in: ids } },
      _count: { _all: true },
    }),
    prisma.call.groupBy({
      by: ["userId"],
      where: { userId: { in: ids } },
      _count: { _all: true },
    }),
    prisma.appointment.groupBy({
      by: ["userId"],
      where: { userId: { in: ids } },
      _count: { _all: true },
    }),
    prisma.client.groupBy({
      by: ["assignedToId"],
      where: { assignedToId: { in: ids } },
      _count: { _all: true },
    }),
  ]);

  const prospectCounts = new Map(prospectGroups.map((row) => [row.assignedToId, row._count._all]));
  const callCounts = new Map(callGroups.map((row) => [row.userId, row._count._all]));
  const appointmentCounts = new Map(appointmentGroups.map((row) => [row.userId, row._count._all]));
  const clientCounts = new Map(clientGroups.map((row) => [row.assignedToId, row._count._all]));

  return reps
    .map((rep) => ({
      id: rep.id,
      name: rep.name,
      _count: {
        assignedProspects: prospectCounts.get(rep.id) || 0,
        loggedCalls: callCounts.get(rep.id) || 0,
        conductedAppointments: appointmentCounts.get(rep.id) || 0,
        managedClients: clientCounts.get(rep.id) || 0,
      },
    }))
    .sort((a, b) => b._count.managedClients - a._count.managedClients || b._count.loggedCalls - a._count.loggedCalls);
}

const VIRGIN_PROSPECT_WHERE = {
  AND: [
    { status: { not: ProspectStatus.CONVERTED } },
    { OR: [{ rawState: null }, { rawState: { isSet: false } }, { rawState: { not: "TRANSFERE_APPELS" } }] },
    { OR: [{ callStatus: null }, { callStatus: { isSet: false } }, { callStatus: { not: "TRANSFERE_APPELS" } }] },
    {
      OR: [
        { callStatus: null },
        { callStatus: { isSet: false } },
        { callStatus: { in: ["", "—", "-", "VIERGE", "AUCUN", "NON EFFECTUE", "NON EFFECTUÉ"] } },
      ],
    },
    {
      OR: [
        { rawState: null },
        { rawState: { isSet: false } },
        { rawState: { in: ["", "NOUVEAU", "NEW", "AUCUN", "VIERGE", "—", "-"] } },
      ],
    },
    { OR: [{ response: null }, { response: { isSet: false } }, { response: "" }] },
    { OR: [{ notes: null }, { notes: { isSet: false } }, { notes: "" }] },
  ],
};

export async function getDashboardMetrics(): Promise<DashboardMetricsResult> {
  const user = await requireAuth();

  const isCommercial =
    user.role === "SALES_REP" ||
    (user.role as any) === "COMMERCIAL";

  const isTechnician =
    user.role === "TECH_LEAD" ||
    user.role === "DEVELOPER" ||
    user.role === "DESIGNER" ||
    user.role === "VIDEO_EDITOR" ||
    (user.role as any) === "TECHNICIEN";

  const isAdmin =
    user.role === "ADMIN" ||
    user.role === "SALES_DIRECTOR" ||
    user.role === "ACCOUNTANT";

  const repFilter = isAdmin ? {} : { assignedToId: user.id };
  const userFilter = isAdmin ? {} : { userId: user.id };

  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const endOfToday = new Date(today);
  endOfToday.setHours(23, 59, 59, 999);

  const goalsPromise = (async () => {
    await ensureEmployeeProfile(user);
    if (isAdmin || user.role === "SALES_DIRECTOR") {
      try {
        const now = new Date();
        const allTeamGoals = await syncAllGoalsForMonth(now.getMonth() + 1, now.getFullYear(), {
          persist: false,
        });
        return { myMonthlyGoals: [] as MonthlyGoalDisplay[], allTeamGoals };
      } catch (err) {
        console.error("Erreur syncAllGoalsForMonth dans dashboard:", err);
        return { myMonthlyGoals: [] as MonthlyGoalDisplay[], allTeamGoals: [] as MonthlyGoalDisplay[] };
      }
    }
    const myMonthlyGoals = await getUserMonthlyGoals(user.id, undefined, undefined, {
      persist: false,
    });
    return { myMonthlyGoals, allTeamGoals: [] as MonthlyGoalDisplay[] };
  })();

  const isTechLead = user.role === "TECH_LEAD";
  const taskFilter = isTechLead ? {} : taskAssignedTo(user.id);

  const [
    totalProspects,
    virginProspects,
    newProspects,
    interestedProspects,
    convertedProspects,
    callsToday,
    totalCalls,
    upcomingAppointments,
    activeClients,
    signedClients,
    finance,
    recentActivitiesRaw,
    salesRepsRaw,
    adminBundle,
    commercialBundle,
    technicianBundle,
    goals,
  ] = await Promise.all([
    prisma.prospect.count({ where: repFilter }),
    prisma.prospect.count({ where: { ...repFilter, ...VIRGIN_PROSPECT_WHERE } }),
    prisma.prospect.count({ where: { ...repFilter, status: ProspectStatus.NEW } }),
    prisma.prospect.count({ where: { ...repFilter, status: ProspectStatus.INTERESTED } }),
    prisma.prospect.count({ where: { ...repFilter, status: ProspectStatus.CONVERTED } }),
    prisma.call.count({ where: { ...userFilter, calledAt: { gte: today } } }),
    prisma.call.count({ where: userFilter }),
    prisma.appointment.count({
      where: {
        ...userFilter,
        ...NON_RELANCE_APPOINTMENT_WHERE,
        startTime: { gte: new Date() },
        status: "SCHEDULED",
      },
    }),
    prisma.client.count({ where: { ...repFilter, status: ClientStatus.ACTIVE } }),
    prisma.client.count({ where: repFilter }),
    isAdmin
      ? Promise.all([
          prisma.client.aggregate({ _sum: { contractValue: true } }),
          prisma.payment.aggregate({
            where: { status: "COMPLETED" },
            _sum: { amount: true },
          }),
        ])
      : Promise.resolve(null),
    isAdmin
      ? prisma.auditLog.findMany({
          take: 8,
          orderBy: { createdAt: "desc" },
          include: { user: { select: { name: true, role: true } } },
        })
      : Promise.resolve([]),
    isAdmin
      ? loadSalesRepLeaderboard()
      : Promise.resolve([]),
    isAdmin
      ? Promise.all([
          prisma.user.count({ where: { isActive: true } }),
          prisma.project.count({
            where: { status: { notIn: ["COMPLETED", "CANCELLED"] } },
          }),
          prisma.projectTask.count({
            where: {
              status: { in: [TaskStatus.TODO, TaskStatus.IN_PROGRESS] },
              priority: { in: [TaskPriority.HIGH, TaskPriority.URGENT] },
            },
          }),
          prisma.invoice.aggregate({
            where: {
              balanceDue: { gt: 0 },
              dueDate: { lt: new Date() },
              status: { notIn: ["PAID", "CANCELLED"] },
            },
            _count: { _all: true },
            _sum: { balanceDue: true },
          }),
          prisma.prospect.count({ where: { status: ProspectStatus.CONTACTED } }),
          prisma.prospect.count({ where: { status: ProspectStatus.MEETING_SCHEDULED } }),
          prisma.prospect.count({ where: { status: ProspectStatus.PROPOSAL_SENT } }),
          prisma.attendance.groupBy({
            by: ["status"],
            where: { date: today },
            _count: { _all: true },
          }),
          prisma.projectTask.findMany({
            where: {
              status: { in: [TaskStatus.TODO, TaskStatus.IN_PROGRESS] },
              priority: { in: [TaskPriority.HIGH, TaskPriority.URGENT] },
            },
            orderBy: [{ priority: "desc" }, { createdAt: "desc" }],
            take: 5,
            include: {
              project: {
                select: {
                  name: true,
                  client: { select: { companyName: true } },
                },
              },
            },
          }),
          prisma.user.count({
            where: { status: "PENDING" },
          }),
        ])
      : Promise.resolve(null),
    isCommercial
      ? Promise.all([
          prisma.appointment.findMany({
            where: {
              userId: user.id,
              ...NON_RELANCE_APPOINTMENT_WHERE,
              status: "SCHEDULED",
              startTime: { gte: today },
            },
            orderBy: { startTime: "asc" },
            take: 6,
            include: {
              prospect: { select: { companyName: true, contactName: true, phone: true } },
              client: { select: { companyName: true, contactName: true, phone: true } },
            },
          }),
          prisma.followUp.findMany({
            where: {
              userId: user.id,
              status: "SCHEDULED",
              scheduledAt: { lte: endOfToday },
            },
            orderBy: { scheduledAt: "asc" },
            take: 6,
            include: {
              prospect: { select: { companyName: true, contactName: true, phone: true } },
              client: { select: { companyName: true, contactName: true, phone: true } },
            },
          }),
          prisma.followUp.count({
            where: { userId: user.id, status: "SCHEDULED" },
          }),
          prisma.followUp.count({
            where: {
              userId: user.id,
              status: "SCHEDULED",
              scheduledAt: { lte: endOfToday },
            },
          }),
          prisma.prospect.findMany({
            where: {
              assignedToId: user.id,
              status: {
                in: [
                  ProspectStatus.INTERESTED,
                  ProspectStatus.MEETING_SCHEDULED,
                  ProspectStatus.PROPOSAL_SENT,
                ],
              },
            },
            orderBy: { updatedAt: "desc" },
            take: 6,
            select: {
              id: true,
              companyName: true,
              contactName: true,
              phone: true,
              wilaya: true,
              sector: true,
              status: true,
              notes: true,
              updatedAt: true,
            },
          }),
        ])
      : Promise.resolve(null),
    isTechnician
      ? Promise.all([
          prisma.projectTask.count({
            where: { ...taskFilter, status: TaskStatus.IN_PROGRESS },
          }),
          prisma.projectTask.count({
            where: { ...taskFilter, status: TaskStatus.TODO },
          }),
          prisma.projectTask.count({
            where: {
              ...taskFilter,
              status: { in: [TaskStatus.TODO, TaskStatus.IN_PROGRESS] },
              priority: { in: [TaskPriority.HIGH, TaskPriority.URGENT] },
            },
          }),
          prisma.projectTask.count({
            where: {
              ...taskFilter,
              status: { in: [TaskStatus.COMPLETED, TaskStatus.VALIDATED] },
            },
          }),
          prisma.project.count({
            where: {
              status: { notIn: ["COMPLETED", "CANCELLED"] },
              code: { not: { startsWith: "ABN-" } },
              name: { not: { startsWith: "Abonnement" } },
            },
          }),
          prisma.client.count({
            where: { status: ClientStatus.ACTIVE },
          }),
          prisma.projectTask.findMany({
            where: {
              ...taskFilter,
              status: { in: [TaskStatus.TODO, TaskStatus.IN_PROGRESS] },
            },
            orderBy: [{ priority: "desc" }, { createdAt: "desc" }],
            take: 7,
            include: {
              project: {
                select: {
                  name: true,
                  prospectId: true,
                  client: { select: { id: true, companyName: true } },
                },
              },
            },
          }),
          prisma.project.findMany({
            where: {
              status: { notIn: ["COMPLETED", "CANCELLED"] },
              code: { not: { startsWith: "ABN-" } },
              name: { not: { startsWith: "Abonnement" } },
            },
            orderBy: { updatedAt: "desc" },
            take: 5,
            include: {
              client: { select: { companyName: true } },
              tasks: { select: { status: true } },
            },
          }),
          prisma.client.findMany({
            where: { status: ClientStatus.ACTIVE },
            orderBy: { updatedAt: "desc" },
            take: 5,
            select: {
              id: true,
              companyName: true,
              brandName: true,
              offerType: true,
              wilaya: true,
              sector: true,
              updatedAt: true,
            },
          }),
        ])
      : Promise.resolve(null),
    goalsPromise,
  ]);

  const totalContractValue = Number(finance?.[0]._sum.contractValue || 0);
  const totalCollected = Number(finance?.[1]._sum.amount || 0);
  const balanceRemaining = Math.max(0, totalContractValue - totalCollected);

  // 5. Taux de conversion
  const conversionRate =
    totalProspects > 0
      ? Math.round((convertedProspects / totalProspects) * 100)
      : 0;

  const recentActivities = recentActivitiesRaw.map((act) => ({
    ...act,
    createdAt: act.createdAt.toISOString(),
  }));

  const salesReps = salesRepsRaw;

  // Données Administrateur spécifiques (Pilotage & Supervision)
  let adminData: DashboardMetricsResult["adminData"] = undefined;
  if (isAdmin && adminBundle) {
    const [
      totalEmployees,
      activeProjectsCount,
      pendingTasksUrgentCount,
      overdueInvoiceTotals,
      pContacted,
      pMeeting,
      pProposal,
      attendanceGroups,
      rawUrgentTasks,
      pendingRegistrationsCount,
    ] = adminBundle;

    const overdueInvoicesCount = overdueInvoiceTotals._count._all;
    const overdueInvoicesAmount = Number(overdueInvoiceTotals._sum.balanceDue || 0);

    const attendanceCount = (status: string) =>
      attendanceGroups.find((row) => row.status === status)?._count._all || 0;
    const isTodayWeekend = [5, 6].includes(new Date().getDay());
    const presentCount = attendanceCount("PRESENT");
    const lateCount = attendanceCount("LATE");
    const absentCount = isTodayWeekend ? 0 : attendanceCount("ABSENT");

    const criticalAlerts: NonNullable<DashboardMetricsResult["adminData"]>["criticalAlerts"] = [];

    // Alerte Début de semaine pour remplir manuellement les thèmes et sujets clients
    const isBeginningOfWeek = [0, 1].includes(new Date().getDay());
    if (isBeginningOfWeek && activeClients > 0) {
      criticalAlerts.push({
        id: "alert-weekly-themes-reminder",
        type: "TASK",
        title: "🔔 Début de semaine : Saisie des Thèmes & Sujets",
        subtitle: `Pensez à remplir manuellement les thèmes et publications pour vos ${activeClients} clients sous contrat`,
        severity: "INFO",
        link: "/rendez-vous",
      });
    }

    if (pendingRegistrationsCount > 0) {
      criticalAlerts.push({
        id: "alert-pending-registrations",
        type: "ATTENDANCE",
        title: `${pendingRegistrationsCount} Demande${pendingRegistrationsCount > 1 ? "s" : ""} d'Inscription Collaborateur`,
        subtitle: "Comptes vérifiés en attente d'approbation par la direction",
        severity: "WARNING",
        link: "/collaborateurs?tab=REQUESTS",
      });
    }

    if (overdueInvoicesCount > 0) {
      criticalAlerts.push({
        id: "alert-overdue-inv",
        type: "INVOICE",
        title: `${overdueInvoicesCount} Facture${overdueInvoicesCount > 1 ? "s" : ""} en Échéance Dépassée`,
        subtitle: `Montant en attente : ${Math.round(overdueInvoicesAmount).toLocaleString("fr-FR")} DA`,
        severity: "URGENT",
        link: "/facturation",
      });
    }

    if (pendingTasksUrgentCount > 0) {
      criticalAlerts.push({
        id: "alert-urgent-tasks",
        type: "TASK",
        title: `${pendingTasksUrgentCount} Tâche${pendingTasksUrgentCount > 1 ? "s" : ""} Prioritaire(s)`,
        subtitle: "Missions critiques en cours de production",
        severity: "WARNING",
        link: "/production",
      });
    }

    if (lateCount > 0 || absentCount > 0) {
      criticalAlerts.push({
        id: "alert-attendance",
        type: "ATTENDANCE",
        title: `Pointage Agence : ${lateCount} retard(s), ${absentCount} absence(s)`,
        subtitle: `${presentCount} présent(s) à l'heure aujourd'hui`,
        severity: "INFO",
        link: "/parametres/pointages",
      });
    }

    adminData = {
      totalEmployees,
      activeProjectsCount,
      pendingTasksUrgentCount,
      overdueInvoicesCount,
      overdueInvoicesAmount,
      pipelineBreakdown: {
        newCount: newProspects,
        contactedCount: pContacted,
        interestedCount: interestedProspects,
        meetingScheduledCount: pMeeting,
        proposalSentCount: pProposal,
        convertedCount: convertedProspects,
      },
      criticalAlerts,
      recentUrgentTasks: rawUrgentTasks.map((t) => ({
        id: t.id,
        title: t.title,
        priority: t.priority,
        projectName: t.project.name,
        clientName: t.project.client?.companyName || "",
        dueDate: t.dueDate ? t.dueDate.toISOString() : null,
      })),
      attendanceTodayStats: {
        present: presentCount,
        late: lateCount,
        absent: absentCount,
        total: totalEmployees,
      },
    };
  }

  // 8. Données Commerciales spécifiques
  let commercialData: DashboardMetricsResult["commercialData"] = undefined;
  if (isCommercial && commercialBundle) {
    const [rawUpcomingAppts, rawPendingFollowUps, pendingFollowUpsCount, dueFollowUpsCount, rawRecentProspects] =
      commercialBundle;

    commercialData = {
      myProspectsCount: totalProspects,
      myNewProspectsCount: newProspects,
      myInterestedProspectsCount: interestedProspects,
      myConvertedProspectsCount: convertedProspects,
      myCallsToday: callsToday,
      myCallsTotal: totalCalls,
      myUpcomingAppointmentsCount: upcomingAppointments,
      myPendingFollowUpsCount: pendingFollowUpsCount,
      myDueFollowUpsCount: dueFollowUpsCount,
      myActiveClientsCount: activeClients,
      myConversionRate: conversionRate,
      upcomingAppointmentsList: rawUpcomingAppts.map((app) => ({
        id: app.id,
        title: app.title,
        startTime: app.startTime.toISOString(),
        type: app.type,
        contactName: app.prospect?.contactName || app.client?.contactName || null,
        companyName: app.prospect?.companyName || app.client?.companyName || null,
        phone: app.prospect?.phone || app.client?.phone || null,
        notes: app.notes,
      })),
      pendingFollowUpsList: rawPendingFollowUps.map((fol) => ({
        id: fol.id,
        stepNumber: fol.stepNumber,
        scheduledAt: fol.scheduledAt.toISOString(),
        contactName: fol.prospect?.contactName || fol.client?.contactName || null,
        companyName: fol.prospect?.companyName || fol.client?.companyName || null,
        phone: fol.prospect?.phone || fol.client?.phone || null,
        notes: fol.notes,
      })),
      recentProspectsList: rawRecentProspects.map((p) => {
        const callMatch = (p.notes || "").match(/\[APPEL_STATUT:([^\]]+)\]/);
        return {
          id: p.id,
          companyName: p.companyName,
          contactName: p.contactName,
          phone: p.phone,
          wilaya: p.wilaya,
          sector: p.sector,
          status: p.status,
          callStatus: callMatch ? callMatch[1] : null,
          updatedAt: p.updatedAt.toISOString(),
        };
      }),
    };
  }

  // 9. Données Technicien spécifiques
  let technicianData: DashboardMetricsResult["technicianData"] = undefined;
  if (isTechnician && technicianBundle) {
    const [
      inProgressCount,
      todoCount,
      urgentCount,
      completedCount,
      activeProjectsCount,
      activeSubscriptionsCount,
      rawUrgentTasks,
      rawActiveProjects,
      rawActiveSubs,
    ] = technicianBundle;

    technicianData = {
      tasksInProgressCount: inProgressCount,
      tasksTodoCount: todoCount,
      tasksUrgentCount: urgentCount,
      tasksCompletedCount: completedCount,
      activeProjectsCount,
      activeSubscriptionsCount,
      urgentTasksList: rawUrgentTasks.map((t) => ({
        id: t.id,
        title: t.title,
        description: t.description,
        status: t.status,
        priority: t.priority,
        dueDate: t.dueDate ? t.dueDate.toISOString() : null,
        projectName: t.project.name,
        clientName: t.project.client?.companyName || "",
        clientId: t.project.client?.id || "",
        prospectProjectId: t.project.prospectId ? t.projectId : null,
      })),
      activeProjectsList: rawActiveProjects.map((p) => {
        const total = p.tasks.length;
        const done = p.tasks.filter(
          (t) => t.status === "COMPLETED" || t.status === "VALIDATED"
        ).length;
        return {
          id: p.id,
          name: p.name,
          code: p.code,
          clientName: p.client?.companyName || "",
          status: p.status,
          totalTasks: total,
          completedTasks: done,
          deadline: p.deadline ? p.deadline.toISOString() : null,
        };
      }),
      activeSubscriptionsList: rawActiveSubs.map((s) => ({
        id: s.id,
        companyName: s.companyName,
        brandName: s.brandName,
        offerType: s.offerType,
        wilaya: s.wilaya,
        sector: s.sector,
        updatedAt: s.updatedAt.toISOString(),
      })),
    };
  }

  const { myMonthlyGoals, allTeamGoals } = goals;

  return {
    role: user.role,
    isCommercial,
    isTechnician,
    isAdmin,
    myMonthlyGoals,
    allTeamGoals,
    totalProspects,
    virginProspects,
    newProspects,
    interestedProspects,
    convertedProspects,
    callsToday,
    totalCalls,
    upcomingAppointments,
    activeClients,
    signedClients,
    totalContractValue,
    totalCollected,
    balanceRemaining,
    conversionRate,
    recentActivities,
    salesReps,
    commercialData,
    technicianData,
    adminData,
  };
}
