"use client";

import { useEffect } from "react";
import type { PushCategory } from "@/lib/pushCategories";
import { desktopNotificationDevice } from "@/components/layout/DesktopPushNotificationControls";

type Reminder = {
  id: string;
  title: string;
  message: string;
  type: string;
  link: string;
  startTime: string;
};

type ResponseData = {
  upcoming: { id: string; startTime: string }[];
  delivered: Reminder[];
  pushCategories: PushCategory[] | null;
  now: number;
};

export const REMINDERS_DISABLED_KEY = "vectora_reminders_disabled";
const SHOWN_KEY = "vectora_reminders_shown";

export function CalendarReminders() {
  useEffect(() => {
    let cancelled = false;
    let running = false;
    let rerun = false;
    let timer: number | undefined;
    const refreshed = new Set<string>();

    const showLocal = async (reminder: Reminder) => {
      const display = async () => {
        if (cancelled || Notification.permission !== "granted") return;
        let shown: Record<string, number> = {};
        try {
          shown = JSON.parse(localStorage.getItem(SHOWN_KEY) || "{}") || {};
        } catch {
          shown = {};
        }
        if (shown[reminder.id]) return;
        const now = Date.now();
        for (const [id, time] of Object.entries(shown)) {
          if (time < now) delete shown[id];
        }
        shown[reminder.id] = new Date(reminder.startTime).getTime() + 24 * 60 * 60 * 1000;
        try {
          localStorage.setItem(SHOWN_KEY, JSON.stringify(shown));
        } catch {
          // Continue if local storage is unavailable.
        }
        const options = {
          body: reminder.message,
          icon: "/icon-192.png",
          tag: reminder.id,
          data: { url: reminder.link },
        };
        const registration = "serviceWorker" in navigator
          ? await navigator.serviceWorker.getRegistration("/")
          : undefined;
        if (registration?.active) {
          await registration.showNotification(reminder.title, options);
        } else {
          const notification = new Notification(reminder.title, options);
          notification.onclick = () => {
            window.focus();
            window.location.assign(reminder.link);
            notification.close();
          };
        }
      };
      if (navigator.locks) {
        await navigator.locks.request("vectora-calendar-reminders", display);
      } else {
        await display();
      }
    };

    const check = async () => {
      if (cancelled) return;
      if (running) {
        rerun = true;
        return;
      }
      if (!navigator.onLine) return;
      running = true;
      window.clearTimeout(timer);
      try {
        let disabled = false;
        try {
          disabled = localStorage.getItem(REMINDERS_DISABLED_KEY) === "1";
        } catch {
          // Local storage may be unavailable.
        }
        const enabled =
          !disabled &&
          "Notification" in window &&
          Notification.permission === "granted";
        let endpoint: string | null = null;
        if (enabled && "serviceWorker" in navigator) {
          const registration = await navigator.serviceWorker.getRegistration("/");
          const subscription = await registration?.pushManager?.getSubscription();
          endpoint = subscription?.endpoint || null;
        }
        const response = await fetch("/api/reminders", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          credentials: "same-origin",
          cache: "no-store",
          body: JSON.stringify({ enabled, endpoint }),
        });
        if (!response.ok || cancelled) return;
        const data: ResponseData = await response.json();
        if (cancelled || !enabled) return;

        for (const reminder of data.delivered) {
          if (data.pushCategories) continue;
          await showLocal(reminder);
        }
        const fresh = data.delivered.filter((r) => !refreshed.has(r.id));
        if (fresh.length) {
          fresh.forEach((r) => refreshed.add(r.id));
          window.dispatchEvent(new Event("crm:new-notification"));
        }

        const offset = data.now - Date.now();
        const delivered = new Set(data.delivered.map((r) => r.id));
        const next = data.upcoming
          .filter((r) => !delivered.has(r.id))
          .map((r) => new Date(r.startTime).getTime() - 30 * 60 * 1000 - offset)
          .sort((a, b) => a - b)[0];
        if (next !== undefined) {
          const delay = Math.max(1000, next - Date.now() + 100);
          if (delay < 60000) {
            timer = window.setTimeout(() => void check(), delay);
          }
        }
      } catch {
        // Retry on the next interval.
      } finally {
        running = false;
        if (rerun && !cancelled) {
          rerun = false;
          window.clearTimeout(timer);
          timer = window.setTimeout(() => void check(), 500);
        }
      }
    };

    // The Windows application receives and displays its own notifications.
    if (desktopNotificationDevice()) return;

    void check();
    const interval = window.setInterval(() => void check(), 60000);
    const onVisible = () => {
      if (document.visibilityState === "visible") void check();
    };
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("online", check);
    window.addEventListener("crm:push-settings-changed", check);
    return () => {
      cancelled = true;
      window.clearInterval(interval);
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("online", check);
      window.removeEventListener("crm:push-settings-changed", check);
    };
  }, []);

  return null;
}
