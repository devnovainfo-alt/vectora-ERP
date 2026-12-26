"use server";

import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/auth";
import { Role, CommissionRuleType, AttendanceStatus, Prisma } from "@prisma/client";
import { revalidatePath } from "next/cache";
import type { SettingsTabKey } from "@/lib/settings-routes";
import { loadOutreachTemplates } from "@/lib/agency-outreach";
import { DEFAULT_OUTREACH_TEMPLATES } from "@/lib/outreach-templates";
import {
  DEFAULT_NOTIFICATION_ROUTING_EMAILS,
  NOTIFICATION_CATEGORY_LABELS,
  ROLE_NOTIFICATION_DEFAULTS,
  type NotificationCategory,
} from "@/lib/notification-routing";

const AGENCY_CONFIG = {
  name: "Vectora Digital Agency",
  address: "Kouba, Alger, Algérie",
  phone: "+213 (0) 550 00 00 00",
  email: "contact@boostera.dz",
  currency: "DA (Dinar Algérien)",
  defaultVatRate: 0,
  baridiMobRip: "00799999002233445521",
};

const NOTIFICATION_ROUTING_DEFAULTS = {
  defaultEmails: DEFAULT_NOTIFICATION_ROUTING_EMAILS,
  roleDefaults: ROLE_NOTIFICATION_DEFAULTS,
  categoryLabels: NOTIFICATION_CATEGORY_LABELS,
};

const USER_SELECT = {
  id: true,
  name: true,
  email: true,
  role: true,
  phone: true,
  isActive: true,
  createdAt: true,
} as const;

function emptySettingsData() {
  return {
    users: [] as Array<{
      id: string;
      name: string;
      email: string;
      role: Role;
      phone: string | null;
      isActive: boolean;
      createdAt: Date;
    }>,
    registrationRequests: [] as Array<{
      id: string;
      name: string;
      email: string;
      phone: string | null;
      role: Role;
      status: string;
      emailVerified: boolean;
      createdAt: string;
      employee: {
        firstName: string;
        lastName: string;
        position: string;
        department: string;
      } | null;
    }>,
    commissionRules: [] as Array<Record<string, unknown>>,
    auditLogs: [] as Array<Record<string, unknown>>,
    attendances: [] as Array<Record<string, unknown>>,
    employees: [] as Array<{
      id: string;
      firstName: string;
      lastName: string;
      position: string;
      department: string;
    }>,
    attendanceStats: {
      totalRecorded: 0,
      todayCount: 0,
      todayCompleted: 0,
      todayLates: 0,
      todayAbsents: 0,
    },
    agencyConfig: AGENCY_CONFIG,
    outreachTemplates: DEFAULT_OUTREACH_TEMPLATES,
    notificationRoutings: [] as Array<{
      id: string;
      label: string;
      email: string;
      role: Role | null;
      categories: string[];
      isActive: boolean;
      createdAt: string | null;
    }>,
    notificationRoutingDefaults: NOTIFICATION_ROUTING_DEFAULTS,
    directionAccessConfigs: [] as Array<{
      id: string;
      profileId: string;
      pageKeys: string[];
      quickActionKeys: string[];
      canAttend: boolean;
      attendeeIds: string[];
    }>,
  };
}

export async function getSettingsDataAction(section: SettingsTabKey = "ATTENDANCE") {
  const user = await getCurrentUser();
  if (!user || (user.role !== "ADMIN" && user.role !== "SALES_DIRECTOR")) {
    throw new Error("Accès réservé à la Direction et aux Administrateurs");
  }

  const data = emptySettingsData();

  if (section === "USERS" || section === "DIRECTION") {
    data.users = await prisma.user.findMany({
      select: USER_SELECT,
      orderBy: { createdAt: "desc" },
    });
  }

  if (section === "USERS") {
    const registrationRequests = await prisma.user.findMany({
      where: {
        status: { in: ["PENDING", "EMAIL_UNVERIFIED"] },
      },
      include: {
        employee: true,
      },
      orderBy: { createdAt: "desc" },
    });
    data.registrationRequests = registrationRequests.map((r) => ({
      id: r.id,
      name: r.name,
      email: r.email,
      phone: r.phone,
      role: r.role,
      status: r.status,
      emailVerified: r.emailVerified,
      createdAt: r.createdAt.toISOString(),
      employee: r.employee
        ? {
            firstName: r.employee.firstName,
            lastName: r.employee.lastName,
            position: r.employee.position,
            department: r.employee.department,
          }
        : null,
    }));
  }

  if (section === "COMMISSIONS") {
    const commissionRules = await prisma.commissionRule.findMany({
      orderBy: { createdAt: "asc" },
    });
    data.commissionRules = commissionRules.map((cr) => ({
      ...cr,
      ratePercentage: Number(cr.ratePercentage),
    }));
  }

  if (section === "AUDIT") {
    const auditLogs = await prisma.auditLog.findMany({
      include: {
        user: {
          select: { id: true, name: true, email: true },
        },
      },
      orderBy: { createdAt: "desc" },
      take: 50,
    });
    data.auditLogs = auditLogs.map((log) => ({
      ...log,
      details: log.details ? log.details : null,
    }));
  }

  if (section === "ATTENDANCE") {
    const [attendances, employees] = await Promise.all([
      prisma.attendance.findMany({
        include: {
          employee: {
            select: {
              id: true,
              firstName: true,
              lastName: true,
              position: true,
              department: true,
              phone: true,
              email: true,
            },
          },
        },
        orderBy: [{ date: "desc" }, { clockIn: "desc" }],
        take: 200,
      }),
      prisma.employee.findMany({
        where: { isActive: true },
        select: {
          id: true,
          firstName: true,
          lastName: true,
          position: true,
          department: true,
        },
        orderBy: { lastName: "asc" },
      }),
    ]);

    const now = new Date();
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const todayAttendances = attendances.filter(
      (a) => new Date(a.date).toDateString() === today.toDateString()
    );
    const todayPresent = todayAttendances.filter(
      (a) => (a.status === "PRESENT" || a.status === "LATE") && a.clockIn !== null
    ).length;
    const todayCompleted = todayAttendances.filter((a) => a.clockOut !== null).length;
    const todayLates = todayAttendances.filter((a) => a.status === "LATE").length;
    const isTodayWeekend = [5, 6].includes(now.getDay());
    const todayAbsents = isTodayWeekend ? 0 : todayAttendances.filter((a) => a.status === "ABSENT").length;

    data.attendances = attendances.map((a) => {
      let durationMinutes = 0;
      if (a.clockIn && a.clockOut) {
        durationMinutes = Math.max(
          0,
          Math.floor((new Date(a.clockOut).getTime() - new Date(a.clockIn).getTime()) / 60000)
        );
      } else if (a.clockIn && new Date(a.date).toDateString() === today.toDateString()) {
        durationMinutes = Math.max(
          0,
          Math.floor((now.getTime() - new Date(a.clockIn).getTime()) / 60000)
        );
      }

      return {
        id: a.id,
        employeeId: a.employeeId,
        date: a.date.toISOString(),
        clockIn: a.clockIn ? a.clockIn.toISOString() : null,
        clockOut: a.clockOut ? a.clockOut.toISOString() : null,
        status: a.status,
        notes: a.notes,
        durationMinutes,
        employee: a.employee,
      };
    });
    data.employees = employees;
    data.attendanceStats = {
      totalRecorded: attendances.length,
      todayCount: todayPresent,
      todayCompleted,
      todayLates,
      todayAbsents,
    };
  }

  if (section === "NOTIFICATIONS") {
    let notificationRoutings: any[] = [];
    try {
      notificationRoutings = await (prisma as any).notificationEmailRouting.findMany({
        orderBy: { createdAt: "desc" },
      });
    } catch (err) {
      console.warn("NotificationEmailRouting table unavailable:", err);
      notificationRoutings = [];
    }
    data.notificationRoutings = (notificationRoutings || []).map((r: any) => ({
      id: r.id,
      label: r.label || "",
      email: r.email,
      role: r.role || null,
      categories: Array.isArray(r.categories) ? r.categories : [],
      isActive: !!r.isActive,
      createdAt: r.createdAt ? new Date(r.createdAt).toISOString() : null,
    }));
  }

  if (section === "AGENCY") {
    data.outreachTemplates = await loadOutreachTemplates();
  }

  if (section === "DIRECTION") {
    let directionAccessConfigs: any[] = [];
    try {
      directionAccessConfigs = await (prisma as any).directionAccessConfig.findMany({
        orderBy: { createdAt: "desc" },
      });
    } catch (err) {
      console.warn("DirectionAccessConfig unavailable:", err);
      directionAccessConfigs = [];
    }
    data.directionAccessConfigs = (directionAccessConfigs || []).map((c: any) => ({
      id: c.id,
      profileId: c.profileId,
      pageKeys: Array.isArray(c.pageKeys) ? c.pageKeys : [],
      quickActionKeys: Array.isArray(c.quickActionKeys) ? c.quickActionKeys : [],
      canAttend: !!c.canAttend,
      attendeeIds: Array.isArray(c.attendeeIds) ? c.attendeeIds : [],
    }));
  }

  return data;
}

export async function adminSaveAttendanceAction(data: {
  employeeId: string;
  date: string;
  clockInTime?: string;
  clockOutTime?: string;
  status: AttendanceStatus;
  notes?: string;
}) {
  const user = await getCurrentUser();
  if (!user || (user.role !== "ADMIN" && user.role !== "SALES_DIRECTOR")) {
    throw new Error("Accès réservé à la direction");
  }

  const [y, m, d] = data.date.split("-").map(Number);
  const dateOnly = new Date(Date.UTC(y, m - 1, d));

  let clockInDate: Date | null = null;
  if (data.clockInTime) {
    const [h, min] = data.clockInTime.split(":").map(Number);
    clockInDate = new Date(y, m - 1, d, h, min, 0);
  }

  let clockOutDate: Date | null = null;
  if (data.clockOutTime) {
    const [h, min] = data.clockOutTime.split(":").map(Number);
    clockOutDate = new Date(y, m - 1, d, h, min, 0);
  }

  const attendance = await prisma.attendance.upsert({
    where: {
      employeeId_date: {
        employeeId: data.employeeId,
        date: dateOnly,
      },
    },
    create: {
      employeeId: data.employeeId,
      date: dateOnly,
      clockIn: clockInDate,
      clockOut: clockOutDate,
      status: data.status,
      notes: data.notes || null,
    },
    update: {
      clockIn: clockInDate !== null ? clockInDate : undefined,
      clockOut: clockOutDate !== null ? clockOutDate : undefined,
      status: data.status,
      notes: data.notes !== undefined ? data.notes : undefined,
    },
  });

  await prisma.auditLog.create({
    data: {
      userId: user.id,
      action: "ADMIN_ADJUST_ATTENDANCE",
      module: "HR",
      entityId: attendance.id,
      details: JSON.stringify({
        employeeId: data.employeeId,
        date: data.date,
        clockInTime: data.clockInTime,
        clockOutTime: data.clockOutTime,
        status: data.status,
      }),
    },
  });

  revalidatePath("/parametres");
  revalidatePath("/rh");
  revalidatePath("/dashboard");
  return { success: true, attendanceId: attendance.id };
}

export async function adminDeleteAttendanceAction(id: string) {
  const user = await getCurrentUser();
  if (!user || user.role !== "ADMIN") {
    throw new Error("Accès réservé à l'administrateur");
  }

  await prisma.attendance.delete({
    where: { id },
  });

  await prisma.auditLog.create({
    data: {
      userId: user.id,
      action: "ADMIN_DELETE_ATTENDANCE",
      module: "HR",
      entityId: id,
      details: JSON.stringify({ attendanceId: id }),
    },
  });

  revalidatePath("/parametres");
  revalidatePath("/rh");
  revalidatePath("/dashboard");
  return { success: true };
}

export async function createUserAction(data: {
  name: string;
  email: string;
  password?: string;
  role: Role;
  phone?: string;
}) {
  const user = await getCurrentUser();
  if (!user || user.role !== "ADMIN") {
    throw new Error("Permission refusée");
  }

  const email = data.email.trim().toLowerCase();
  const existing = await prisma.user.findUnique({ where: { email } });
  if (existing) throw new Error("Cet email est déjà utilisé");

  const newUser = await prisma.user.create({
    data: {
      name: data.name.trim(),
      email,
      passwordHash: "$2b$10$defaultHashForStaffChangeOnFirstLogin",
      role: data.role,
      phone: data.phone?.trim() || null,
      isActive: true,
    },
  });

  await prisma.auditLog.create({
    data: {
      userId: user.id,
      action: "CREATE",
      module: "AUTH",
      entityId: newUser.id,
      details: JSON.stringify({ email, role: data.role, name: data.name }),
    },
  });

  revalidatePath("/parametres");
  return { success: true, userId: newUser.id };
}

export async function updateUserAction(
  id: string,
  data: Partial<{
    name: string;
    role: Role;
    phone: string;
    isActive: boolean;
  }>
) {
  const user = await getCurrentUser();
  if (!user || user.role !== "ADMIN") {
    throw new Error("Permission refusée");
  }

  const targetUser = await prisma.user.findUnique({ where: { id } });
  if (!targetUser) throw new Error("Utilisateur introuvable");

  if (targetUser.role === "ADMIN" || targetUser.email === "admin@boostera.dz") {
    if (data.isActive === false) {
      throw new Error("Impossible de désactiver le compte administrateur.");
    }
    if (data.role && data.role !== "ADMIN") {
      throw new Error("Impossible de modifier le rôle du compte administrateur.");
    }
  }

  await prisma.user.update({
    where: { id },
    data,
  });

  await prisma.auditLog.create({
    data: {
      userId: user.id,
      action: "UPDATE",
      module: "AUTH",
      entityId: id,
      details: JSON.stringify(data),
    },
  });

  revalidatePath("/parametres");
  return { success: true };
}

export async function createCommissionRuleAction(data: {
  name: string;
  ruleType: CommissionRuleType;
  ratePercentage: number;
  description?: string;
}) {
  const user = await getCurrentUser();
  if (!user || user.role !== "ADMIN") {
    throw new Error("Permission refusée");
  }

  const rule = await prisma.commissionRule.create({
    data: {
      name: data.name.trim(),
      ruleType: data.ruleType,
      ratePercentage: Number(data.ratePercentage),
      description: data.description?.trim() || null,
      isActive: true,
    },
  });

  revalidatePath("/parametres");
  return { success: true, ruleId: rule.id };
}

export async function updateCommissionRuleAction(
  id: string,
  data: Partial<{
    name: string;
    ratePercentage: number;
    isActive: boolean;
    description: string;
  }>
) {
  const user = await getCurrentUser();
  if (!user || user.role !== "ADMIN") {
    throw new Error("Permission refusée");
  }

  const updateData: Prisma.CommissionRuleUpdateInput = {};
  if (data.name) updateData.name = data.name;
  if (data.description !== undefined) updateData.description = data.description;
  if (data.isActive !== undefined) updateData.isActive = data.isActive;
  if (data.ratePercentage !== undefined)
    updateData.ratePercentage = Number(data.ratePercentage);

  await prisma.commissionRule.update({
    where: { id },
    data: updateData,
  });

  revalidatePath("/parametres");
  return { success: true };
}

export async function createNotificationRoutingAction(data: {
  label?: string;
  email: string;
  role?: Role | null;
  categories: NotificationCategory[];
  isActive?: boolean;
}) {
  const user = await getCurrentUser();
  if (!user || user.role !== "ADMIN") {
    throw new Error("Permission refusée");
  }

  const email = (data.email || "").trim().toLowerCase();
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new Error("Adresse e-mail invalide");
  }

  const categories = Array.from(new Set((data.categories || []).filter(Boolean)));
  if (categories.length === 0) {
    throw new Error("Sélectionnez au moins un type de notification");
  }

  try {
    const created = await (prisma as any).notificationEmailRouting.create({
      data: {
        label: data.label?.trim() || null,
        email,
        role: data.role || null,
        categories,
        isActive: data.isActive !== false,
      },
    });

    await prisma.auditLog.create({
      data: {
        userId: user.id,
        action: "CREATE_NOTIFICATION_ROUTING",
        module: "SETTINGS",
        entityId: created.id,
        details: JSON.stringify({ email, role: data.role || null, categories }),
      },
    });

    revalidatePath("/parametres");
    return { success: true, id: created.id };
  } catch (err: any) {
    const msg = err?.message || "Erreur lors de l'enregistrement";
    if (msg.includes("notificationEmailRouting") || msg.includes("does not exist")) {
      throw new Error("La table de routage des notifications n'existe pas encore. Appliquez la migration Prisma (db push) puis réessayez.");
    }
    throw new Error(msg);
  }
}

export async function updateNotificationRoutingAction(
  id: string,
  data: Partial<{
    label: string;
    email: string;
    role: Role | null;
    categories: NotificationCategory[];
    isActive: boolean;
  }>
) {
  const user = await getCurrentUser();
  if (!user || user.role !== "ADMIN") {
    throw new Error("Permission refusée");
  }

  const updateData: any = {};
  if (data.label !== undefined) updateData.label = data.label?.trim() || null;
  if (data.email !== undefined) {
    const email = data.email.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error("Adresse e-mail invalide");
    updateData.email = email;
  }
  if (data.role !== undefined) updateData.role = data.role || null;
  if (data.categories !== undefined) {
    const categories = Array.from(new Set((data.categories || []).filter(Boolean)));
    if (categories.length === 0) throw new Error("Sélectionnez au moins un type de notification");
    updateData.categories = categories;
  }
  if (data.isActive !== undefined) updateData.isActive = data.isActive;

  try {
    await (prisma as any).notificationEmailRouting.update({ where: { id }, data: updateData });
    await prisma.auditLog.create({
      data: {
        userId: user.id,
        action: "UPDATE_NOTIFICATION_ROUTING",
        module: "SETTINGS",
        entityId: id,
        details: JSON.stringify(updateData),
      },
    });
    revalidatePath("/parametres");
    return { success: true };
  } catch (err: any) {
    const msg = err?.message || "Erreur lors de la mise à jour";
    if (msg.includes("notificationEmailRouting") || msg.includes("does not exist")) {
      throw new Error("La table de routage des notifications n'existe pas encore. Appliquez la migration Prisma (db push).");
    }
    throw new Error(msg);
  }
}

export async function deleteNotificationRoutingAction(id: string) {
  const user = await getCurrentUser();
  if (!user || user.role !== "ADMIN") {
    throw new Error("Permission refusée");
  }

  try {
    await (prisma as any).notificationEmailRouting.delete({ where: { id } });
    await prisma.auditLog.create({
      data: {
        userId: user.id,
        action: "DELETE_NOTIFICATION_ROUTING",
        module: "SETTINGS",
        entityId: id,
        details: JSON.stringify({ id }),
      },
    });
    revalidatePath("/parametres");
    return { success: true };
  } catch (err: any) {
    const msg = err?.message || "Erreur lors de la suppression";
    if (msg.includes("notificationEmailRouting") || msg.includes("does not exist")) {
      throw new Error("La table de routage des notifications n'existe pas encore. Appliquez la migration Prisma (db push).");
    }
    throw new Error(msg);
  }
}


/** Enregistre la configuration d'accès d'un profil Direction principale (pages CRM + participation). */
export async function saveDirectionAccessConfigAction(data: {
  profileId: string;
  pageKeys: string[];
  quickActionKeys?: string[];
  canAttend: boolean;
  attendeeIds: string[];
}) {
  const user = await getCurrentUser();
  if (!user || (user.role !== "ADMIN" && user.role !== "SALES_DIRECTOR")) {
    throw new Error("Accès réservé à la Direction et aux Administrateurs");
  }
  if (!data.profileId) throw new Error("Profil requis");

  const payload = {
    pageKeys: Array.from(
      new Set([
        ...(data.pageKeys || []).filter((key) => Boolean(key) && key !== "__DIRECTION_CATALOG_V2__"),
        "__DIRECTION_CATALOG_V2__",
      ])
    ),
    quickActionKeys: Array.from(
      new Set([
        ...(data.quickActionKeys || []).filter((key) => Boolean(key) && key !== "__QUICK_ACCESS_V1__"),
        "__QUICK_ACCESS_V1__",
      ])
    ),
    canAttend: !!data.canAttend,
    attendeeIds: Array.from(new Set((data.attendeeIds || []).filter(Boolean))),
  };

  try {
    await (prisma as any).directionAccessConfig.upsert({
      where: { profileId: data.profileId },
      create: { profileId: data.profileId, ...payload },
      update: payload,
    });

    await prisma.auditLog.create({
      data: {
        userId: user.id,
        action: "SAVE_DIRECTION_ACCESS_CONFIG",
        module: "SETTINGS",
        entityId: data.profileId,
        details: JSON.stringify(payload),
      },
    });

    revalidatePath("/parametres");
    revalidatePath("/parametres/direction");
    revalidatePath("/rendez-vous");
    return { success: true };
  } catch (err: any) {
    const msg = err?.message || "Erreur lors de l'enregistrement";
    if (msg.includes("directionAccessConfig") || msg.includes("Unknown argument") || msg.includes("does not exist")) {
      throw new Error("La configuration Direction n'est pas encore disponible. Exécutez prisma generate/db push puis réessayez.");
    }
    throw new Error(msg);
  }
}
