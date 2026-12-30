"use server";

import { prisma } from "@/lib/prisma";
import { getTaskAssigneeIds, splitTaskAssignees, taskAssignedTo } from "@/lib/taskAssignees";
import { requireAuth, hashPassword, verifyPassword } from "@/lib/auth";
import { createAuditLog } from "@/lib/audit";
import {
  sendAccountApprovedEmail,
  sendAccountRejectedEmail,
  sendEmailChangeVerificationEmail,
  sendPasswordResetEmail,
} from "@/lib/email";
import crypto from "crypto";
import { Role, UserStatus, DepartmentType } from "@prisma/client";
import { headers } from "next/headers";
import { revalidatePath } from "next/cache";

export async function getAppUrl(): Promise<string> {
  try {
    const headersList = await headers();
    const host = headersList.get("x-forwarded-host") || headersList.get("host");
    const proto = headersList.get("x-forwarded-proto") || (host?.includes("localhost") ? "http" : "https");
    if (host && !host.includes("localhost")) {
      return `${proto}://${host}`;
    }
  } catch {
    // headers() might not be available in cron or background jobs
  }

  if (process.env.VERCEL_PROJECT_PRODUCTION_URL) {
    return `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL.replace(/\/$/, "")}`;
  }
  if (process.env.VERCEL_URL) {
    return `https://${process.env.VERCEL_URL.replace(/\/$/, "")}`;
  }
  if (process.env.NEXT_PUBLIC_VERCEL_URL) {
    return `https://${process.env.NEXT_PUBLIC_VERCEL_URL.replace(/\/$/, "")}`;
  }
  if (process.env.NEXT_PUBLIC_APP_URL && !process.env.NEXT_PUBLIC_APP_URL.includes("localhost")) {
    return process.env.NEXT_PUBLIC_APP_URL.replace(/\/$/, "");
  }

  return (process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3000").replace(/\/$/, "");
}

async function requireAdminUser() {
  const user = await requireAuth();
  if (user.role !== "ADMIN" && user.role !== "SALES_DIRECTOR") {
    throw new Error("Accès réservé aux administrateurs.");
  }
  return user;
}

export async function getRegistrationRequestsAction() {
  await requireAdminUser();

  const requests = await prisma.user.findMany({
    where: {
      status: { in: [UserStatus.PENDING, UserStatus.EMAIL_UNVERIFIED] },
    },
    include: {
      employee: true,
    },
    orderBy: { createdAt: "desc" },
  });

  return requests.map((r) => ({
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

export async function approveRegistrationRequestAction(userId: string) {
  const admin = await requireAdminUser();

  const target = await prisma.user.findUnique({
    where: { id: userId },
    include: { employee: true },
  });

  if (!target) {
    throw new Error("Utilisateur introuvable.");
  }

  // Activation complète
  await prisma.user.update({
    where: { id: userId },
    data: {
      status: "ACTIVE",
      isActive: true,
      approvedAt: new Date(),
      approvedById: admin.id,
      rejectionReason: null,
      rejectedAt: null,
      rejectedById: null,
    },
  });

  if (target.employee) {
    await prisma.employee.update({
      where: { id: target.employee.id },
      data: { isActive: true },
    });
  }

  // Envoi de l'e-mail d'approbation
  const appUrl = await getAppUrl();
  await sendAccountApprovedEmail(target.email, target.name, `${appUrl}/login`);

  await createAuditLog({
    userId: admin.id,
    action: "APPROVE_REGISTRATION",
    module: "AUTH",
    details: {
      approvedUserId: target.id,
      approvedUserName: target.name,
      approvedUserEmail: target.email,
    },
  });

  return { success: true };
}

export async function rejectRegistrationRequestAction(userId: string, reason?: string | null) {
  const admin = await requireAdminUser();

  const target = await prisma.user.findUnique({
    where: { id: userId },
  });

  if (!target) {
    throw new Error("Utilisateur introuvable.");
  }

  const cleanReason = reason?.trim() || null;

  await prisma.user.update({
    where: { id: userId },
    data: {
      status: "REJECTED",
      isActive: false,
      rejectionReason: cleanReason,
      rejectedAt: new Date(),
      rejectedById: admin.id,
    },
  });

  await sendAccountRejectedEmail(target.email, target.name, cleanReason);

  await createAuditLog({
    userId: admin.id,
    action: "REJECT_REGISTRATION",
    module: "AUTH",
    details: {
      rejectedUserId: target.id,
      rejectedUserName: target.name,
      rejectedUserEmail: target.email,
      reason: cleanReason,
    },
  });

  return { success: true };
}

export async function setPendingRegistrationRequestAction(userId: string) {
  const admin = await requireAdminUser();

  await prisma.user.update({
    where: { id: userId },
    data: {
      status: "PENDING",
      isActive: false,
      rejectionReason: null,
      rejectedAt: null,
      rejectedById: null,
    },
  });

  await createAuditLog({
    userId: admin.id,
    action: "SET_PENDING_REGISTRATION",
    module: "AUTH",
    details: { targetUserId: userId },
  });

  return { success: true };
}

export interface CollaboratorFilterParams {
  search?: string;
  status?: string;
  department?: string;
}

export async function getCollaboratorsListAction(filters: CollaboratorFilterParams = {}) {
  await requireAdminUser();

  const whereClause: any = {};

  if (filters.status && filters.status !== "ALL") {
    whereClause.status = filters.status as UserStatus;
  }

  if (filters.department && filters.department !== "ALL") {
    whereClause.employee = {
      department: filters.department as DepartmentType,
    };
  }

  if (filters.search && filters.search.trim()) {
    const q = filters.search.trim().toLowerCase();
    whereClause.OR = [
      { name: { contains: q, mode: "insensitive" } },
      { email: { contains: q, mode: "insensitive" } },
      { phone: { contains: q, mode: "insensitive" } },
      { employee: { position: { contains: q, mode: "insensitive" } } },
    ];
  }

  const users = await prisma.user.findMany({
    where: whereClause,
    include: {
      employee: true,
      _count: {
        select: {
          assignedProspects: true,
          managedClients: true,
          assignedTasks: true,
          loggedCalls: true,
        },
      },
    },
    orderBy: { createdAt: "desc" },
  });

  const sharedTasks = await prisma.projectTask.findMany({
    where: { additionalAssigneeIds: { hasSome: users.map((u) => u.id) } },
    select: { assigneeId: true, additionalAssigneeIds: true },
  });

  return users.map((u) => ({
    id: u.id,
    name: u.name,
    email: u.email,
    pendingEmail: u.pendingEmail,
    phone: u.phone,
    role: u.role,
    status: u.status,
    isActive: u.isActive,
    emailVerified: u.emailVerified,
    lastLoginAt: u.lastLoginAt ? u.lastLoginAt.toISOString() : null,
    passwordChangedAt: u.passwordChangedAt ? u.passwordChangedAt.toISOString() : null,
    createdAt: u.createdAt.toISOString(),
    employee: u.employee
      ? {
          id: u.employee.id,
          firstName: u.employee.firstName,
          lastName: u.employee.lastName,
          position: u.employee.position,
          department: u.employee.department,
          baseSalary: Number(u.employee.baseSalary || 0),
          hireDate: u.employee.hireDate.toISOString(),
        }
      : null,
    counts: {
      ...u._count,
      assignedTasks:
        u._count.assignedTasks +
        sharedTasks.filter((t) => t.assigneeId !== u.id && t.additionalAssigneeIds.includes(u.id)).length,
    },
  }));
}

export async function getCollaboratorDetailAction(userId: string) {
  await requireAdminUser();

  const user = await prisma.user.findUnique({
    where: { id: userId },
    include: {
      employee: true,
      auditLogs: {
        take: 10,
        orderBy: { createdAt: "desc" },
      },
    },
  });

  if (!user) {
    throw new Error("Collaborateur introuvable.");
  }

  return {
    id: user.id,
    name: user.name,
    email: user.email,
    pendingEmail: user.pendingEmail,
    phone: user.phone,
    role: user.role,
    status: user.status,
    isActive: user.isActive,
    emailVerified: user.emailVerified,
    emailVerifiedAt: user.emailVerifiedAt ? user.emailVerifiedAt.toISOString() : null,
    rejectionReason: user.rejectionReason,
    lastLoginAt: user.lastLoginAt ? user.lastLoginAt.toISOString() : null,
    passwordChangedAt: user.passwordChangedAt ? user.passwordChangedAt.toISOString() : null,
    createdAt: user.createdAt.toISOString(),
    employee: user.employee
      ? {
          id: user.employee.id,
          firstName: user.employee.firstName,
          lastName: user.employee.lastName,
          position: user.employee.position,
          department: user.employee.department,
          baseSalary: Number(user.employee.baseSalary || 0),
          hireDate: user.employee.hireDate.toISOString(),
        }
      : null,
    auditLogs: user.auditLogs.map((a) => ({
      id: a.id,
      action: a.action,
      module: a.module,
      details: a.details,
      createdAt: a.createdAt.toISOString(),
    })),
  };
}

export async function initiateEmailChangeAction(userId: string, newEmail: string) {
  const admin = await requireAdminUser();
  const cleanNewEmail = newEmail.trim().toLowerCase();

  const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  if (!emailRegex.test(cleanNewEmail)) {
    throw new Error("Format d'adresse e-mail invalide.");
  }

  const existing = await prisma.user.findFirst({
    where: {
      OR: [{ email: cleanNewEmail }, { pendingEmail: cleanNewEmail }],
      NOT: { id: userId },
    },
  });

  if (existing) {
    throw new Error("Cette adresse e-mail est déjà attribuée à un autre compte.");
  }

  const target = await prisma.user.findUnique({
    where: { id: userId },
  });

  if (!target) {
    throw new Error("Utilisateur introuvable.");
  }

  if (target.email === cleanNewEmail) {
    throw new Error("La nouvelle adresse e-mail est identique à l'adresse actuelle.");
  }

  // Validation directe par l'administrateur sans envoi d'email
  await prisma.user.update({
    where: { id: userId },
    data: {
      email: cleanNewEmail,
      emailVerified: true,
      emailVerifiedAt: new Date(),
      pendingEmail: null,
      emailChangeToken: null,
      emailChangeTokenExpiresAt: null,
    },
  });

  await createAuditLog({
    userId: admin.id,
    action: "ADMIN_UPDATE_EMAIL",
    module: "AUTH",
    details: {
      targetUserId: userId,
      oldEmail: target.email,
      newEmail: cleanNewEmail,
      validatedDirectly: true,
    },
  });

  revalidatePath("/collaborateurs");
  revalidatePath("/parametres");

  return { success: true, email: cleanNewEmail };
}

export async function toggleUserSuspensionAction(userId: string, shouldSuspend: boolean) {
  const admin = await requireAdminUser();

  const target = await prisma.user.findUnique({
    where: { id: userId },
  });

  if (!target) {
    throw new Error("Utilisateur introuvable.");
  }

  if (target.id === admin.id) {
    throw new Error("Vous ne pouvez pas suspendre votre propre compte administrateur.");
  }

  const nextStatus: UserStatus = shouldSuspend ? "SUSPENDED" : "ACTIVE";

  await prisma.user.update({
    where: { id: userId },
    data: {
      status: nextStatus,
      isActive: !shouldSuspend,
    },
  });

  await createAuditLog({
    userId: admin.id,
    action: shouldSuspend ? "SUSPEND_USER" : "UNSUSPEND_USER",
    module: "AUTH",
    details: { targetUserId: userId, userEmail: target.email },
  });

  return { success: true, status: nextStatus };
}

export async function adminTriggerPasswordResetAction(userId: string) {
  const admin = await requireAdminUser();

  const target = await prisma.user.findUnique({
    where: { id: userId },
  });

  if (!target) {
    throw new Error("Utilisateur introuvable.");
  }

  const resetToken = crypto.randomBytes(32).toString("hex");
  const expiresAt = new Date(Date.now() + 60 * 60 * 1000); // 1h

  await prisma.user.update({
    where: { id: userId },
    data: {
      resetPasswordToken: resetToken,
      resetPasswordTokenExpiresAt: expiresAt,
    },
  });

  const appUrl = await getAppUrl();
  const resetUrl = `${appUrl}/reset-password?token=${resetToken}`;

  await sendPasswordResetEmail(target.email, target.name, resetUrl);

  await createAuditLog({
    userId: admin.id,
    action: "ADMIN_TRIGGER_PASSWORD_RESET",
    module: "AUTH",
    details: { targetUserId: userId, userEmail: target.email },
  });

  return { success: true };
}

export async function adminDirectSetUserPasswordAction(userId: string, newPassword: string) {
  const admin = await requireAdminUser();

  if (!newPassword || newPassword.length < 6) {
    throw new Error("Le mot de passe doit comporter au moins 6 caractères.");
  }

  const target = await prisma.user.findUnique({
    where: { id: userId },
  });

  if (!target) {
    throw new Error("Utilisateur introuvable.");
  }

  const passwordHash = await hashPassword(newPassword);

  await prisma.user.update({
    where: { id: userId },
    data: {
      passwordHash,
      passwordChangedAt: new Date(),
      resetPasswordToken: null,
      resetPasswordTokenExpiresAt: null,
    },
  });

  await createAuditLog({
    userId: admin.id,
    action: "ADMIN_DIRECT_PASSWORD_SET",
    module: "AUTH",
    details: { targetUserId: userId, userEmail: target.email },
  });

  return { success: true };
}

export async function updateCollaboratorProfileAction(
  userId: string,
  data: {
    name: string;
    phone?: string | null;
    email: string;
    emailVerified: boolean;
    role: Role;
    status: UserStatus;
    position?: string | null;
    department?: DepartmentType | null;
    newPassword?: string | null;
  }
) {
  const admin = await requireAdminUser();
  const name = data.name.trim();
  const email = data.email.trim().toLowerCase();
  const phone = data.phone?.trim() || null;
  const position = data.position?.trim() || "Collaborateur";
  const department = data.department || "ADMINISTRATION";

  if (!name) {
    throw new Error("Le nom du collaborateur est obligatoire.");
  }

  const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  if (!emailRegex.test(email)) {
    throw new Error("Format d'adresse e-mail invalide.");
  }

  const allowedRoles: Role[] = [
    "ADMIN",
    "SALES_DIRECTOR",
    "SALES_REP",
    "TECH_LEAD",
    "DEVELOPER",
    "DESIGNER",
    "VIDEO_EDITOR",
    "ACCOUNTANT",
    "HR",
  ];
  if (!allowedRoles.includes(data.role)) {
    throw new Error("Rôle invalide.");
  }

  const allowedStatuses: UserStatus[] = [
    "PENDING",
    "EMAIL_UNVERIFIED",
    "APPROVED",
    "ACTIVE",
    "REJECTED",
    "SUSPENDED",
    "ARCHIVED",
  ];
  if (!allowedStatuses.includes(data.status)) {
    throw new Error("Statut invalide.");
  }

  const allowedDepartments: DepartmentType[] = [
    "COMMERCIAL",
    "PROSPECTION",
    "SALES",
    "CUSTOMER_RELATIONS",
    "MARKETING",
    "SOCIAL_MEDIA",
    "ADS",
    "CONTENT",
    "TECHNICAL",
    "DESIGN",
    "VIDEO",
    "DEVELOPMENT",
    "ADMINISTRATION",
    "FINANCE",
    "HR",
  ];
  if (!allowedDepartments.includes(department)) {
    throw new Error("Département invalide.");
  }

  const target = await prisma.user.findUnique({
    where: { id: userId },
    include: { employee: true },
  });
  if (!target) {
    throw new Error("Collaborateur introuvable.");
  }

  if (target.id === admin.id && (data.status === "SUSPENDED" || data.status === "ARCHIVED" || data.status === "REJECTED")) {
    throw new Error("Vous ne pouvez pas désactiver votre propre compte.");
  }

  const emailTaken = await prisma.user.findFirst({
    where: {
      OR: [{ email }, { pendingEmail: email }],
      NOT: { id: userId },
    },
    select: { id: true },
  });
  if (emailTaken) {
    throw new Error("Cette adresse e-mail est déjà attribuée à un autre compte.");
  }

  const nameParts = name.split(/\s+/);
  const firstName = nameParts[0] || name;
  const lastName = nameParts.slice(1).join(" ");
  const isActive =
    data.status !== "SUSPENDED" && data.status !== "REJECTED" && data.status !== "ARCHIVED";

  const password = data.newPassword?.trim() || "";
  if (password && password.length < 6) {
    throw new Error("Le mot de passe doit comporter au moins 6 caractères.");
  }

  await prisma.user.update({
    where: { id: userId },
    data: {
      name,
      phone,
      email,
      emailVerified: data.emailVerified,
      emailVerifiedAt: data.emailVerified ? target.emailVerifiedAt || new Date() : null,
      role: data.role,
      status: data.status,
      isActive,
      ...(email !== target.email ? { pendingEmail: null } : {}),
      ...(password
        ? {
            passwordHash: await hashPassword(password),
            passwordChangedAt: new Date(),
            resetPasswordToken: null,
            resetPasswordTokenExpiresAt: null,
          }
        : {}),
    },
  });

  if (target.employee) {
    await prisma.employee.update({
      where: { id: target.employee.id },
      data: {
        firstName,
        lastName,
        phone,
        email,
        position,
        department,
        isActive,
      },
    });
  } else {
    await prisma.employee.create({
      data: {
        userId,
        firstName,
        lastName,
        phone,
        email,
        position,
        department,
        baseSalary: 0,
        isActive,
      },
    });
  }

  await createAuditLog({
    userId: admin.id,
    action: "ADMIN_UPDATE_COLLABORATOR",
    module: "AUTH",
    details: {
      targetUserId: userId,
      name,
      email,
      role: data.role,
      status: data.status,
      passwordChanged: Boolean(password),
    },
  });

  revalidatePath("/collaborateurs");
  revalidatePath("/parametres");

  return { success: true };
}

export async function updateUserRoleAction(userId: string, role: Role) {
  const admin = await requireAdminUser();

  await prisma.user.update({
    where: { id: userId },
    data: { role },
  });

  await createAuditLog({
    userId: admin.id,
    action: "UPDATE_USER_ROLE",
    module: "AUTH",
    details: { targetUserId: userId, newRole: role },
  });

  return { success: true };
}

export async function deleteCollaboratorAction(
  userId: string,
  adminPassword: string,
  options?: { keepArchivedDatabase?: boolean }
) {
  const admin = await requireAdminUser();
  const password = adminPassword.trim();
  if (!password) {
    throw new Error("Saisissez votre mot de passe pour confirmer la suppression.");
  }

  const adminRecord = await prisma.user.findUnique({
    where: { id: admin.id },
    select: { passwordHash: true },
  });
  if (!adminRecord || !(await verifyPassword(password, adminRecord.passwordHash))) {
    throw new Error("Mot de passe incorrect.");
  }

  const keepArchivedDatabase = options?.keepArchivedDatabase !== false;
  if (!keepArchivedDatabase) {
    throw new Error(
      "La suppression sans conservation de la base de données n'est pas autorisée. Cochez l'option pour archiver le collaborateur et conserver ses prospects, clients, appels et historique dans le CRM."
    );
  }

  if (userId === admin.id) {
    throw new Error("Vous ne pouvez pas supprimer votre propre compte.");
  }

  const target = await prisma.user.findUnique({
    where: { id: userId },
    select: { id: true, name: true, email: true, role: true, status: true },
  });
  if (!target || target.status === "ARCHIVED") {
    throw new Error("Collaborateur introuvable.");
  }

  if (target.role === "ADMIN") {
    const activeAdmins = await prisma.user.count({
      where: { role: "ADMIN", isActive: true, status: { not: "ARCHIVED" } },
    });
    if (activeAdmins <= 1) {
      throw new Error("Impossible de supprimer le dernier administrateur.");
    }
  }

  const assignedTasks = await prisma.projectTask.findMany({
    where: taskAssignedTo(userId),
    select: { id: true, assigneeId: true, additionalAssigneeIds: true },
  });
  for (const task of assignedTasks) {
    await prisma.projectTask.update({
      where: { id: task.id },
      data: splitTaskAssignees(getTaskAssigneeIds(task).filter((id) => id !== userId)),
    });
  }

  await prisma.user.update({
    where: { id: userId },
    data: {
      status: "ARCHIVED",
      isActive: false,
      email: `deleted-${userId}@deleted.local`,
      passwordHash: await hashPassword(crypto.randomBytes(24).toString("hex")),
      pendingEmail: null,
      resetPasswordToken: null,
      resetPasswordTokenExpiresAt: null,
    },
  });

  await createAuditLog({
    userId: admin.id,
    action: "DELETE_COLLABORATOR",
    module: "AUTH",
    entityId: userId,
    details: {
      targetUserId: userId,
      previousEmail: target.email,
      previousName: target.name,
      clientsKept: true,
      prospectsKept: true,
      assignmentsKept: true,
      historyKept: true,
      keepArchivedDatabase: true,
    },
  });

  revalidatePath("/collaborateurs");
  revalidatePath("/clients");
  revalidatePath("/prospection");
  revalidatePath("/base-prospects");
  revalidatePath("/appels");
  return { success: true, archived: true, assignmentsKept: true };
}
