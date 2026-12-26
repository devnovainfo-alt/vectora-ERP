"use client";

import React, { useEffect, useRef, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { useOffline } from "next/offline";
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

    const refreshCount = async () => {
      const items = await listOfflineOutboxItems();
      setPendingCount(items.length);
    };

    window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
      if (!isServerAction(input, init)) {
        return originalFetch(input, init);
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
    };
  }, []);

  useEffect(() => {
    let cancelled = false;

    const flushPreviousSession = async () => {
      if (!navigator.onLine || isOffline) return;
      const sessionId = getOfflineSessionId();
      const items = (await listOfflineOutboxItems()).filter((item) => item.sessionId !== sessionId);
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
          if (remaining.length === 0) router.refresh();
        }
      } finally {
        if (!cancelled) setSyncing(false);
      }
    };

    flushPreviousSession().catch(() => undefined);
    window.addEventListener("online", flushPreviousSession);
    return () => {
      cancelled = true;
      window.removeEventListener("online", flushPreviousSession);
    };
  }, [isOffline, router]);

  const offline = isOffline || browserOffline;
  if (!offline && !syncing) return <>{children}</>;

  return (
    <>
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
      {children}
    </>
  );
}
