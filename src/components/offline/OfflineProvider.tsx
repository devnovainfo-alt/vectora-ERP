"use client";

import React, { useEffect, useRef, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { useOffline } from "next/offline";
import { isDesktopApp, sendDesktopMessage } from "@/lib/desktop-bridge";
import {
  base64ToBuffer,
  bufferToBase64,
  deleteOfflineOutboxItem,
  getOfflineSessionId,
  hashOfflineBody,
  listOfflineOutboxItems,
  putOfflineOutboxItem,
  clearOfflineOutbox,
} from "@/lib/offline-outbox";

const CACHE_NAME = "vectora-offline-v1";

function isServerAction(input: RequestInfo | URL, init?: RequestInit): boolean {
  const headers = new Headers(init?.headers || (input instanceof Request ? input.headers : undefined));
  return headers.has("Next-Action") || headers.has("next-action");
}

async function serializeRequest(input: RequestInfo | URL, init?: RequestInit) {
  const request = input instanceof Request ? input : new Request(input, init);
  const headers: Record<string, string> = {};
  request.headers.forEach((value, key) => {
    if (key.toLowerCase() === "content-length") return;
    headers[key] = value;
  });
  const buffer = await request.clone().arrayBuffer();
  const body = bufferToBase64(buffer);
  const id = await hashOfflineBody(`${request.method}:${request.url}:${body}`);
  return { request, headers, body, id };
}

export function OfflineProvider({ children }: { children: React.ReactNode }) {
  const isOffline = useOffline();
  const router = useRouter();
  const pathname = usePathname();
  const [pendingCount, setPendingCount] = useState(0);
  const [syncing, setSyncing] = useState(false);
  const [browserOffline, setBrowserOffline] = useState(false);
  const nativeFetchRef = useRef<typeof window.fetch | null>(null);
  const [desktopOffline, setDesktopOffline] = useState(false);
  const desktopFlushRef = useRef<Promise<void> | null>(null);

  useEffect(() => {
    setBrowserOffline(!navigator.onLine);
    const onOffline = () => setBrowserOffline(true);
    const onOnline = () => setBrowserOffline(false);
    window.addEventListener("offline", onOffline);
    window.addEventListener("online", onOnline);
    return () => {
      window.removeEventListener("offline", onOffline);
      window.removeEventListener("online", onOnline);
    };
  }, []);

  useEffect(() => {
    if (!("serviceWorker" in navigator)) return;
    navigator.serviceWorker.register("/sw.js", { scope: "/", updateViaCache: "none" }).catch(() => undefined);
  }, []);

  useEffect(() => {
    if (pathname === "/login") {
      try {
        localStorage.removeItem("vectora_push_categories");
        localStorage.removeItem("vectora_reminders_disabled");
        localStorage.removeItem("vectora_reminders_shown");
      } catch {
        // Local storage may be unavailable.
      }
      if ("serviceWorker" in navigator) {
        navigator.serviceWorker.getRegistration("/").then(async (registration) => {
          if (!registration) return;
          const subscription = await registration.pushManager?.getSubscription();
          if (subscription) await subscription.unsubscribe();
          const notifications = await registration.getNotifications();
          notifications.forEach((notification) => notification.close());
        }).catch(() => undefined);
      }
      clearOfflineOutbox().catch(() => undefined);
      if ("caches" in window) caches.delete(CACHE_NAME).catch(() => undefined);
    }
  }, [pathname]);

  useEffect(() => {
    const originalFetch = window.fetch.bind(window);
    nativeFetchRef.current = originalFetch;
    const sessionId = getOfflineSessionId();

    const desktop = isDesktopApp();
    let lastInteraction = 0;
    const onInteraction = () => { lastInteraction = Date.now(); };
    if (desktop) {
      window.addEventListener("pointerdown", onInteraction, true);
      window.addEventListener("keydown", onInteraction, true);
      window.addEventListener("submit", onInteraction, true);
    }
    const notifyChange = () => {
      if (desktop && Date.now() - lastInteraction < 15_000) {
        sendDesktopMessage({ type: "changed" });
      }
    };

    const refreshCount = async () => {
      const items = await listOfflineOutboxItems();
      setPendingCount(items.length);
      if (desktop) sendDesktopMessage({ type: "pending", count: items.length });
    };

    window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
      if (!isServerAction(input, init)) {
        if (!desktop) return originalFetch(input, init);
        const response = await originalFetch(input, init);
        const method = (init?.method || (input instanceof Request ? input.method : "GET")).toUpperCase();
        if (response.ok && !["GET", "HEAD", "OPTIONS"].includes(method)) {
          sendDesktopMessage({ type: "session" });
          notifyChange();
        }
        return response;
      }

      const serialized = await serializeRequest(input, init);
      await putOfflineOutboxItem({
        id: serialized.id,
        sessionId,
        url: serialized.request.url,
        method: serialized.request.method,
        headers: serialized.headers,
        body: serialized.body,
        createdAt: Date.now(),
      });
      await refreshCount();

      try {
        const response = await originalFetch(input, init);
        if (response.ok) {
          await deleteOfflineOutboxItem(serialized.id);
          await refreshCount();
          notifyChange();
        }
        return response;
      } catch (error) {
        await refreshCount();
        throw error;
      }
    };

    refreshCount().catch(() => undefined);

    return () => {
      window.fetch = originalFetch;
      if (desktop) {
        window.removeEventListener("pointerdown", onInteraction, true);
        window.removeEventListener("keydown", onInteraction, true);
        window.removeEventListener("submit", onInteraction, true);
      }
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    const desktop = isDesktopApp();

    const flushPreviousSession = async () => {
      if (!navigator.onLine || (isOffline && !desktop)) return;
      if (desktop && desktopFlushRef.current) return desktopFlushRef.current;

      const run = async () => {
        const sessionId = getOfflineSessionId();
        if (desktop && window.location.pathname === "/login") return;
        // Next.js retries failed actions from the current page itself.
        // Only replay actions left by a previous page to avoid duplicates.
        const items = (await listOfflineOutboxItems()).filter(
          (item) => item.sessionId !== sessionId
        );
        if (items.length === 0) {
          setPendingCount((await listOfflineOutboxItems()).length);
          return;
        }

        setSyncing(true);
        try {
          for (const item of items) {
            const send = nativeFetchRef.current || fetch;
            const response = await send(item.url, {
              method: item.method,
              headers: item.headers,
              body: base64ToBuffer(item.body),
              credentials: "include",
            });
            if (!response.ok) break;
            await deleteOfflineOutboxItem(item.id);
          }
          if (!cancelled) {
            const remaining = await listOfflineOutboxItems();
            setPendingCount(remaining.length);
            if (desktop) {
              sendDesktopMessage({ type: "pending", count: remaining.length });
              sendDesktopMessage({ type: "changed" });
            }
            if (remaining.length === 0) router.refresh();
          }
        } finally {
          if (!cancelled) setSyncing(false);
        }
      };

      if (!desktop) return run();
      const promise = run();
      desktopFlushRef.current = promise;
      try {
        await promise;
      } finally {
        desktopFlushRef.current = null;
      }
    };

    const onDesktopOffline = () => setDesktopOffline(true);
    const onDesktopReconnect = () => {
      setDesktopOffline(false);
      flushPreviousSession().catch(() => undefined);
    };
    const onDesktopSync = () => {
      flushPreviousSession()
        .then(() => { if (!cancelled) router.refresh(); })
        .catch(() => undefined);
    };

    flushPreviousSession().catch(() => undefined);
    window.addEventListener("online", flushPreviousSession);
    if (desktop) {
      window.addEventListener("vectora-desktop-offline", onDesktopOffline);
      window.addEventListener("vectora-desktop-reconnect", onDesktopReconnect);
      window.addEventListener("vectora-desktop-sync", onDesktopSync);
    }
    return () => {
      cancelled = true;
      window.removeEventListener("online", flushPreviousSession);
      if (desktop) {
        window.removeEventListener("vectora-desktop-offline", onDesktopOffline);
        window.removeEventListener("vectora-desktop-reconnect", onDesktopReconnect);
        window.removeEventListener("vectora-desktop-sync", onDesktopSync);
      }
    };
  }, [isOffline, router]);

  const offline = isOffline || browserOffline || desktopOffline;
  return (
    <>
      {offline || syncing ? (
        <div
          role="status"
          className="fixed top-0 inset-x-0 z-[80] px-3 py-2 text-center text-xs font-semibold text-white bg-amber-600 shadow-lg"
        >
          {syncing
            ? "Connexion rétablie. Mise à jour de la base de données..."
            : offline
              ? pendingCount > 0
                ? `Hors connexion. ${pendingCount} action${pendingCount > 1 ? "s" : ""} en attente, envoi dès le retour du réseau.`
                : "Hors connexion. Les pages déjà ouvertes restent disponibles."
              : `${pendingCount} action${pendingCount > 1 ? "s" : ""} en attente de synchronisation.`}
        </div>
      ) : null}
      {children}
    </>
  );
}
