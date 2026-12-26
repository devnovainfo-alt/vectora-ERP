import { redirect } from "next/navigation";
import { cache } from "react";
import { getCurrentUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { CRM_PAGE_OPTIONS, QUICK_ACCESS_MARKER } from "@/lib/constants";
import { directionPageAllowed, visibleQuickActionKeys, type DirectionPageKey } from "@/lib/directionAccessShared";

export type { DirectionPageKey };

export interface DirectionAccessSnapshot {
  configured: boolean;
  pageKeys: string[];
  quickActionKeys: string[];
  quickAccessConfigured: boolean;
  canAttend: boolean;
  attendeeIds: string[];
}

export const getDirectionAccess = cache(async (userId: string): Promise<DirectionAccessSnapshot> => {
  try {
    const config = await prisma.directionAccessConfig.findUnique({
      where: { profileId: userId },
    });
    if (!config) {
      return {
        configured: false,
        pageKeys: [],
        quickActionKeys: [],
        quickAccessConfigured: false,
        canAttend: true,
        attendeeIds: [],
      };
    }
    const quickActionKeys = Array.isArray(config.quickActionKeys) ? config.quickActionKeys : [];
    return {
      configured: true,
      pageKeys: Array.isArray(config.pageKeys) ? config.pageKeys : [],
      quickActionKeys,
      quickAccessConfigured: quickActionKeys.includes(QUICK_ACCESS_MARKER),
      canAttend: !!config.canAttend,
      attendeeIds: Array.isArray(config.attendeeIds) ? config.attendeeIds : [],
    };
  } catch (error) {
    console.warn("Direction access config unavailable:", error);
    return {
      configured: false,
      pageKeys: [],
      quickActionKeys: [],
      quickAccessConfigured: false,
      canAttend: true,
      attendeeIds: [],
    };
  }
});

export async function getAllowedQuickActionKeys(user: { id: string }): Promise<string[] | null> {
  const access = await getDirectionAccess(user.id);
  if (!access.quickAccessConfigured) return null;
  return visibleQuickActionKeys(access.quickActionKeys);
}

export async function getAllowedDirectionHrefs(user: { id: string; role: string }): Promise<string[] | null> {
  if (user.role === "ADMIN") return null;
  const access = await getDirectionAccess(user.id);
  if (!access.configured) return null;
  const hrefs: string[] = CRM_PAGE_OPTIONS.filter((page) => directionPageAllowed(page.key, access.pageKeys)).map((page) => page.href);
  if (
    (hrefs.includes("/calendrier-technicien") || hrefs.includes("/calendrier-commercial")) &&
    !hrefs.includes("/rendez-vous")
  ) {
    hrefs.push("/rendez-vous");
  }
  return hrefs;
}

const COMMERCIAL_ROLES = new Set(["SALES_REP", "COMMERCIAL"]);
const TECHNICIAN_ROLES = new Set(["TECH_LEAD", "DEVELOPER", "DESIGNER", "VIDEO_EDITOR", "TECHNICIEN", "TECHNICIAN"]);

function roleDefaultAllowsPage(role: string, pageKey: DirectionPageKey): boolean {
  if (pageKey === "CALENDRIER_TACHES") return !COMMERCIAL_ROLES.has(role);
  if (pageKey === "RENDEZ_VOUS") return !TECHNICIAN_ROLES.has(role);
  return true;
}

export async function userCanOpenDirectionPage(
  user: { id: string; role: string },
  pageKey: DirectionPageKey
): Promise<boolean> {
  if (user.role === "ADMIN") return true;
  const access = await getDirectionAccess(user.id);
  if (access.configured) return directionPageAllowed(pageKey, access.pageKeys);
  return roleDefaultAllowsPage(user.role, pageKey);
}

export async function getWeeklyPublicationCollaborators() {
  const [users, configs] = await Promise.all([
    prisma.user.findMany({
      where: { isActive: true },
      select: { id: true, name: true, role: true },
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    }),
    prisma.directionAccessConfig.findMany({ select: { profileId: true, pageKeys: true } }),
  ]);
  const byUser = new Map(configs.map((c) => [c.profileId, c.pageKeys || []]));
  const eligible = users.filter((user) => {
    if (user.role === "ADMIN") return true;
    const keys = byUser.get(user.id);
    return (["PRODUCTION", "CALENDRIER_TACHES"] as const).every((key) =>
      keys ? directionPageAllowed(key, keys) : roleDefaultAllowsPage(user.role, key)
    );
  });
  const collaborators = eligible.filter((u) => u.role !== "ADMIN");
  return collaborators.length > 0 ? collaborators : eligible;
}

export async function userCanLoadRhData(user: { id: string; role: string }): Promise<boolean> {
  if (user.role === "ADMIN" || user.role === "SALES_DIRECTOR" || user.role === "HR") return true;
  const access = await getDirectionAccess(user.id);
  if (!access.configured) return false;
  return directionPageAllowed("RH", access.pageKeys) || directionPageAllowed("EQUIPES", access.pageKeys);
}

export async function enforceDirectionPage(pageKey: DirectionPageKey) {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (user.role === "ADMIN") return user;

  const access = await getDirectionAccess(user.id);
  if (access.configured && !directionPageAllowed(pageKey, access.pageKeys)) {
    const fallback =
      CRM_PAGE_OPTIONS.find((page) => directionPageAllowed(page.key, access.pageKeys) && page.key !== pageKey && page.key !== "ABONNEMENTS")?.href ||
      "/dashboard";
    redirect(fallback === CRM_PAGE_OPTIONS.find((page) => page.key === pageKey)?.href ? "/dashboard" : fallback);
  }
  return user;
}

export async function getBlockedMeetingUserIds(): Promise<Set<string>> {
  try {
    const configs = await prisma.directionAccessConfig.findMany({
      select: { profileId: true, canAttend: true },
    });
    return new Set(configs.filter((config) => !config.canAttend).map((config) => config.profileId));
  } catch {
    return new Set();
  }
}

export async function getMeetingRules(currentUserId: string): Promise<{
  canCreate: boolean;
  allowedIds: string[] | null;
  blockedIds: Set<string>;
}> {
  const access = await getDirectionAccess(currentUserId);
  const blockedIds = await getBlockedMeetingUserIds();
  return {
    canCreate: access.configured ? access.canAttend : true,
    allowedIds: access.configured && access.attendeeIds.length > 0 ? access.attendeeIds : null,
    blockedIds,
  };
}

export function filterMeetingUsers<T extends { id: string }>(
  users: T[],
  rules: { allowedIds: string[] | null },
  blockedIds: Set<string>
): T[] {
  return users.filter((user) => {
    if (blockedIds.has(user.id)) return false;
    if (rules.allowedIds && !rules.allowedIds.includes(user.id)) return false;
    return true;
  });
}
