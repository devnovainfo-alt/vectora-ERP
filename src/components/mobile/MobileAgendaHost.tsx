"use client";

import dynamic from "next/dynamic";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { usePathname, useRouter } from "next/navigation";
import { CalendarDays } from "lucide-react";
import {
  cachedWidgetIdentity,
  clearMobileWidget,
  hasNativeWidget,
  isMobileDevice,
  isNativeMobile,
  nativeWidget,
  readWidgetPrefs,
  MOBILE_WIDGET_CACHE_KEY,
  MOBILE_WIDGET_CLEARED,
  OPEN_MOBILE_WIDGET,
  type WidgetTab,
} from "@/lib/mobileWidget";
import styles from "./MobileAgendaWidget.module.css";
import { useMobileWidgetScale } from "./MobileWidgetScale";
import { clearAndroidNotifications } from "@/components/layout/AndroidPushNotificationControls";

const MobileAgendaWidget = dynamic(
  () => import("./MobileAgendaWidget").then((module) => module.MobileAgendaWidget),
  { ssr: false }
);

let authenticatedUser: string | null = null;
let owners = 0;
const listeners = new Set<() => void>();

function publish(user: string | null) {
  if (authenticatedUser === user) return;
  authenticatedUser = user;
  listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

let cleanupTimer: number | undefined;

export function MobileAgendaSession({ userId }: { userId: string }) {
  useEffect(() => {
    owners++;
    window.clearTimeout(cleanupTimer);
    const cached = cachedWidgetIdentity();
    if ((cached && cached.userId !== userId) || (authenticatedUser && authenticatedUser !== userId)) {
      clearMobileWidget(false);
    }
    publish(userId);
    return () => {
      owners--;
      // Keep the widget mounted while navigating between authenticated pages.
      cleanupTimer = window.setTimeout(() => {
        if (owners === 0) publish(null);
      }, 100);
    };
  }, [userId]);
  return null;
}

const publicPaths = ["/login", "/register", "/forgot-password", "/reset-password", "/verify-email"];

export function MobileAgendaHost() {
  const { containerStyle } = useMobileWidgetScale();
  const pathname = usePathname();
  const user = useSyncExternalStore(subscribe, () => authenticatedUser, () => null);
  const [mobile, setMobile] = useState(false);
  const [open, setOpen] = useState<{ tab?: WidgetTab; id: number } | null>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const launcherRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const timer = window.setTimeout(() => setMobile(isMobileDevice()), 0);
    return () => window.clearTimeout(timer);
  }, []);

  useEffect(() => {
    const onOpen = (event: Event) => {
      const tab = (event as CustomEvent<{ tab?: WidgetTab }>).detail?.tab;
      setOpen({ tab, id: Date.now() });
    };
    window.addEventListener(OPEN_MOBILE_WIDGET, onOpen);
    return () => window.removeEventListener(OPEN_MOBILE_WIDGET, onOpen);
  }, []);

  useEffect(() => {
    const isPublic = publicPaths.some((path) => pathname === path || pathname.startsWith(`${path}/`));
    if (isPublic) {
      if (pathname === "/login") {
        clearMobileWidget();
        void clearAndroidNotifications();
      }
      const timer = window.setTimeout(() => setOpen(null), 0);
      return () => window.clearTimeout(timer);
    }
  }, [pathname]);

  useEffect(() => {
    if (!user || !isMobileDevice()) return;
    let cancelled = false;

    const check = async () => {
      if (document.visibilityState !== "visible") return;
      try {
        const response = await fetch("/api/desktop/status", { cache: "no-store", credentials: "same-origin" });
        if (!response.ok || cancelled) return;
        const status = await response.json();
        if (cancelled) return;
        if (!status.authenticated) {
          clearMobileWidget();
          return;
        }
        const cached = cachedWidgetIdentity();
        if (cached && cached.access !== status.access) clearMobileWidget(false);
        if (isNativeMobile() && hasNativeWidget()) {
          const prefs = readWidgetPrefs();
          void nativeWidget("sync", { scope: prefs.scope, taskScope: prefs.taskScope });
        }
      } catch {
        // Keep saved data while offline.
      }
    };

    void check();
    const interval = window.setInterval(() => void check(), 60000);
    document.addEventListener("visibilitychange", check);
    window.addEventListener("online", check);
    const storage = (event: StorageEvent) => {
      if (event.key === MOBILE_WIDGET_CACHE_KEY && event.newValue === null) {
        window.dispatchEvent(new Event(MOBILE_WIDGET_CLEARED));
      }
    };
    window.addEventListener("storage", storage);
    return () => {
      cancelled = true;
      window.clearInterval(interval);
      document.removeEventListener("visibilitychange", check);
      window.removeEventListener("online", check);
      window.removeEventListener("storage", storage);
    };
  }, [user]);

  const isPublic = publicPaths.some((path) => pathname === path || pathname.startsWith(`${path}/`));
  const visible = Boolean(open && user && !isPublic && pathname !== "/widget-mobile");

  useEffect(() => {
    if (!visible) return;
    const previousFocus = document.activeElement as HTMLElement | null;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    dialogRef.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setOpen(null);
        return;
      }
      if (event.key !== "Tab" || !dialogRef.current) return;
      const elements = Array.from(
        dialogRef.current.querySelectorAll<HTMLElement>(
          'button:not([disabled]), select:not([disabled]), input:not([disabled]), a[href], [tabindex="0"]'
        )
      );
      if (!elements.length) return;
      const first = elements[0];
      const last = elements[elements.length - 1];
      if (event.shiftKey && (document.activeElement === first || document.activeElement === dialogRef.current)) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = previousOverflow;
      document.removeEventListener("keydown", onKey);
      previousFocus?.focus?.();
    };
  }, [visible]);

  return (
    <>
      {mobile && user && !isPublic && !visible && pathname !== "/widget-mobile" ? (
        <button
          ref={launcherRef}
          type="button"
          className={styles.launcher}
          aria-label="Ouvrir le widget agenda et tâches"
          onClick={() => setOpen({ id: Date.now() })}
        >
          <CalendarDays size={18} />
          Mon agenda
        </button>
      ) : null}
      {visible && user
        ? createPortal(
            <div
              className={styles.overlay}
              style={containerStyle}
              onMouseDown={(event) => {
                if (event.target === event.currentTarget) setOpen(null);
              }}
            >
              <div
                ref={dialogRef}
                role="dialog"
                aria-modal="true"
                aria-label="Mon agenda"
                tabIndex={-1}
                style={{ display: "flex", justifyContent: "center", width: "100%", height: "100%", outline: "none", pointerEvents: "none" }}
              >
                <div style={{ display: "flex", justifyContent: "center", width: "100%", maxWidth: containerStyle ? "none" : 480, height: "100%", pointerEvents: "auto" }}>
                  <MobileAgendaWidget
                    key={`${user}-${open!.id}`}
                    userId={user}
                    initialTab={open!.tab}
                    onClose={() => setOpen(null)}
                  />
                </div>
              </div>
            </div>,
            document.body
          )
        : null}
    </>
  );
}

export function MobileAgendaPage({ userId, tab }: { userId: string; tab?: WidgetTab }) {
  const router = useRouter();
  const { containerStyle } = useMobileWidgetScale();
  return (
    <div className={styles.page} style={containerStyle}>
      <MobileAgendaSession userId={userId} />
      <MobileAgendaWidget
        key={`${userId}-${tab || ""}`}
        userId={userId}
        initialTab={tab}
        onClose={() => router.push("/dashboard")}
      />
    </div>
  );
}

export function MobileAgendaMenuButton({ onSelect }: { onSelect: () => void }) {
  const [mobile, setMobile] = useState(false);
  const pathname = usePathname();
  useEffect(() => {
    const timer = window.setTimeout(() => setMobile(isMobileDevice()), 0);
    return () => window.clearTimeout(timer);
  }, []);
  if (!mobile) return null;
  return (
    <button
      type="button"
      onClick={() => {
        onSelect();
        if (pathname === "/widget-mobile") return;
        window.dispatchEvent(new CustomEvent(OPEN_MOBILE_WIDGET));
      }}
      className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-xs text-neutral-300 hover:text-neutral-100 hover:bg-neutral-800/80 transition-colors cursor-pointer"
    >
      <CalendarDays className="w-3.5 h-3.5 text-blue-400" />
      <span>Widget agenda et tâches</span>
    </button>
  );
}
