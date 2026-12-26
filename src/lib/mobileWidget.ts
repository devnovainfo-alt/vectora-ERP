export type Scope = "mine" | "all";
export type Kind = "task" | "appointment" | "reminder";
export type WidgetTab = "calendar" | "tasks";

export interface CalendarItem {
  id: string;
  kind: Kind;
  title: string;
  date: string;
  time: string;
  endTime: string;
  status: string;
  done: boolean;
  subtitle: string;
  location: string;
  phone: string;
  notes: string;
  assignee: string;
  path: string;
}

export interface TodayTask {
  id: string;
  title: string;
  date: string;
  time: string;
  noDueDate: boolean;
  status: string;
  done: boolean;
  priority: string;
  priorityLabel: string;
  project: string;
  notes: string;
  assignee: string;
  path: string;
  canChange: boolean;
}

export interface WidgetData {
  user: { id: string; name: string };
  access: string;
  expiresAt: number;
  today: string;
  syncedAt: string;
  calendar: {
    month: string;
    scope: Scope;
    truncated: boolean;
    access: { tasks: boolean; appointments: boolean; reminders: boolean };
    canViewTeam: boolean;
    items: CalendarItem[];
  };
  tasks: {
    today: string;
    scope: Scope;
    allowed: boolean;
    truncated: boolean;
    items: TodayTask[];
  };
}

interface Cache {
  userId: string;
  access: string;
  expiresAt: number;
  entries: { key: string; data: WidgetData }[];
}

type CapacitorWindow = Window & {
  Capacitor?: {
    isNativePlatform?: () => boolean;
    getPlatform?: () => string;
    isPluginAvailable?: (name: string) => boolean;
    nativePromise?: (plugin: string, method: string, options?: Record<string, unknown>) => Promise<any>;
  };
};

const CACHE_KEY = "vectora_mobile_widget_cache";
const PREFS_KEY = "vectora_mobile_widget_prefs";
export const OPEN_MOBILE_WIDGET = "vectora:open-mobile-widget";
export const MOBILE_WIDGET_CLEARED = "vectora:mobile-widget-cleared";

export function capacitor() {
  if (typeof window === "undefined") return undefined;
  return (window as CapacitorWindow).Capacitor;
}

export function isNativeMobile() {
  if (typeof window === "undefined") return false;
  return Boolean(capacitor()?.isNativePlatform?.()) || navigator.userAgent.includes("VectoraERPApp/");
}

export function isMobileDevice() {
  if (typeof window === "undefined" || navigator.userAgent.includes("VectoraDesktop/")) return false;
  return isNativeMobile() || /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);
}

export function mobilePlatform(): "android" | "ios" {
  const platform = capacitor()?.getPlatform?.();
  if (platform === "ios" || platform === "android") return platform;
  if (typeof navigator !== "undefined" && /iPhone|iPad|iPod/i.test(navigator.userAgent)) return "ios";
  return "android";
}

export function hasNativeWidget() {
  const cap = capacitor();
  return Boolean(cap?.nativePromise && cap.isPluginAvailable?.("VectoraWidget"));
}

export async function nativeWidget(method: "sync" | "clear" | "pin", options: Record<string, unknown> = {}) {
  if (!hasNativeWidget()) return null;
  try {
    return await capacitor()!.nativePromise!("VectoraWidget", method, options);
  } catch {
    return null;
  }
}

export function algeriaToday() {
  return new Date(Date.now() + 60 * 60 * 1000).toISOString().slice(0, 10);
}

export function addDays(day: string, count: number) {
  return new Date(Date.parse(`${day}T00:00:00Z`) + count * 86400000).toISOString().slice(0, 10);
}

export function shiftMonth(month: string, count: number) {
  const [year, m] = month.split("-").map(Number);
  return new Date(Date.UTC(year, m - 1 + count, 1)).toISOString().slice(0, 7);
}

export function formatDay(day: string, options: Intl.DateTimeFormatOptions) {
  const text = new Intl.DateTimeFormat("fr-FR", { ...options, timeZone: "UTC" }).format(
    new Date(`${day}T12:00:00Z`)
  );
  return text.charAt(0).toUpperCase() + text.slice(1);
}

export function formatSync(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  const local = new Date(date.getTime() + 3600000).toISOString();
  const time = local.slice(11, 16);
  return local.slice(0, 10) === algeriaToday()
    ? time
    : `${local.slice(8, 10)}/${local.slice(5, 7)} ${time}`;
}

export function cacheEntryKey(month: string, scope: Scope, taskScope: Scope) {
  return `${month}|${scope}|${taskScope}`;
}

function readCache(): Cache | null {
  try {
    const raw = localStorage.getItem(CACHE_KEY);
    if (!raw) return null;
    const cache = JSON.parse(raw) as Cache;
    if (!cache.userId || !Array.isArray(cache.entries) || !cache.expiresAt || cache.expiresAt <= Date.now()) {
      localStorage.removeItem(CACHE_KEY);
      return null;
    }
    return cache;
  } catch {
    return null;
  }
}

export function readWidgetCache(key: string, userId?: string): WidgetData | null {
  const cache = readCache();
  if (!cache || (userId && cache.userId !== userId)) return null;
  return cache.entries.find((entry) => entry.key === key)?.data || null;
}

export function writeWidgetCache(key: string, data: WidgetData) {
  try {
    const previous = readCache();
    const same = previous && previous.userId === data.user.id && previous.access === data.access;
    const entries = same ? previous.entries.filter((entry) => entry.key !== key) : [];
    entries.unshift({ key, data });
    const cache: Cache = {
      userId: data.user.id,
      access: data.access,
      expiresAt: data.expiresAt,
      entries: entries.slice(0, 6),
    };
    while (cache.entries.length) {
      try {
        localStorage.setItem(CACHE_KEY, JSON.stringify(cache));
        return;
      } catch {
        cache.entries.pop();
      }
    }
    localStorage.removeItem(CACHE_KEY);
  } catch {
    // The widget remains usable when local storage is unavailable.
  }
}

export function cachedWidgetIdentity() {
  const cache = readCache();
  return cache ? { userId: cache.userId, access: cache.access } : null;
}

export function readWidgetPrefs(): { tab: WidgetTab; scope: Scope; taskScope: Scope } {
  try {
    const value = JSON.parse(localStorage.getItem(PREFS_KEY) || "{}");
    return {
      tab: value.tab === "tasks" ? "tasks" : "calendar",
      scope: value.scope === "all" ? "all" : "mine",
      taskScope: value.taskScope === "all" ? "all" : "mine",
    };
  } catch {
    return { tab: "calendar", scope: "mine", taskScope: "mine" };
  }
}

export function writeWidgetPrefs(prefs: { tab: WidgetTab; scope: Scope; taskScope: Scope }) {
  try {
    localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
  } catch {
    // Preferences are optional.
  }
}

export function clearMobileWidget(notifyNative = true) {
  if (typeof window === "undefined") return;
  try {
    localStorage.removeItem(CACHE_KEY);
    localStorage.removeItem(PREFS_KEY);
  } catch {
    // Local storage may be unavailable.
  }
  window.dispatchEvent(new Event(MOBILE_WIDGET_CLEARED));
  if (notifyNative) void nativeWidget("clear");
}

export function dropOtherWidgetCache(data: WidgetData) {
  const identity = cachedWidgetIdentity();
  if (identity && (identity.userId !== data.user.id || identity.access !== data.access)) {
    try {
      localStorage.removeItem(CACHE_KEY);
      if (identity.userId !== data.user.id) localStorage.removeItem(PREFS_KEY);
    } catch {
      // Local storage may be unavailable.
    }
  }
}

export function removeWidgetCacheEntries() {
  try {
    localStorage.removeItem(CACHE_KEY);
  } catch {
    // Local storage may be unavailable.
  }
}

export function safeWidgetPath(path: string) {
  if (!path || !path.startsWith("/") || path.startsWith("//") || path.includes("\\")) return "/rendez-vous";
  return path;
}

export const MOBILE_WIDGET_CACHE_KEY = CACHE_KEY;
