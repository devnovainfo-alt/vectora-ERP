"use client";

import { useEffect } from "react";
import { usePathname, useRouter } from "next/navigation";
import { isDesktopApp, sendDesktopMessage } from "@/lib/desktop-bridge";

let initialPageCached = false;

export function DesktopBridge() {
  const router = useRouter();
  const pathname = usePathname();

  useEffect(() => {
    if (!isDesktopApp()) return;
    sendDesktopMessage({ type: pathname === "/offline" ? "offline-page" : "page" });
    sendDesktopMessage({ type: "session" });

    if (pathname === "/login") {
      initialPageCached = false;
      return;
    }
    if (initialPageCached || pathname === "/offline" || !("serviceWorker" in navigator)) return;

    let cancelled = false;
    const timer = window.setTimeout(() => {
      navigator.serviceWorker.ready.then((registration) => {
        if (cancelled || initialPageCached || !navigator.onLine) return;
        if (window.location.pathname === "/login") return;
        initialPageCached = true;
        registration.active?.postMessage({ type: "cache-current-page", url: window.location.href });
      }).catch(() => undefined);
    }, 3000);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [pathname]);

  useEffect(() => {
    if (!isDesktopApp()) return;

    let cancelled = false;
    let offline = !navigator.onLine;
    const prefetched = new Map<string, number>();

    const eligible = (anchor: HTMLAnchorElement | null): string | null => {
      if (!anchor || anchor.hasAttribute("download") || anchor.target === "_blank") return null;
      if (window.location.pathname === "/login" || offline || !navigator.onLine) return null;
      try {
        const url = new URL(anchor.href, window.location.href);
        if (url.origin !== window.location.origin) return null;
        if (
          url.pathname.startsWith("/api/") ||
          url.pathname.startsWith("/_next/") ||
          /^\/(login|logout|register|offline)(\/|$)/.test(url.pathname) ||
          /\.[a-zA-Z0-9]+$/.test(url.pathname)
        ) return null;
        const target = url.pathname + url.search;
        if (target === window.location.pathname + window.location.search) return null;
        return target;
      } catch {
        return null;
      }
    };

    const prefetch = (anchor: HTMLAnchorElement | null) => {
      const target = eligible(anchor);
      if (!target || cancelled) return;
      const previous = prefetched.get(target);
      if (previous && Date.now() - previous < 30_000) return;
      if (prefetched.size > 100) prefetched.clear();
      prefetched.set(target, Date.now());
      router.prefetch(target);
    };

    const onIntent = (event: Event) => {
      const element = event.target instanceof Element ? event.target : null;
      prefetch(element?.closest("a[href]") as HTMLAnchorElement | null);
    };

    let index = 0;
    let timer: number | undefined;
    const warmNavigation = () => {
      if (cancelled) return;
      const links = Array.from(document.querySelectorAll<HTMLAnchorElement>("aside a[href], nav a[href]"));
      if (index < Math.min(links.length, 8) && !offline) {
        prefetch(links[index++]);
        timer = window.setTimeout(warmNavigation, 700);
      }
    };
    timer = window.setTimeout(warmNavigation, 2500);

    const onOffline = () => {
      offline = true;
      prefetched.clear();
    };
    const onOnline = () => {
      offline = false;
      prefetched.clear();
    };

    document.addEventListener("pointerover", onIntent, { passive: true });
    document.addEventListener("focusin", onIntent);
    window.addEventListener("vectora-desktop-offline", onOffline);
    window.addEventListener("vectora-desktop-reconnect", onOnline);
    window.addEventListener("offline", onOffline);
    window.addEventListener("online", onOnline);

    return () => {
      cancelled = true;
      if (timer !== undefined) window.clearTimeout(timer);
      document.removeEventListener("pointerover", onIntent);
      document.removeEventListener("focusin", onIntent);
      window.removeEventListener("vectora-desktop-offline", onOffline);
      window.removeEventListener("vectora-desktop-reconnect", onOnline);
      window.removeEventListener("offline", onOffline);
      window.removeEventListener("online", onOnline);
    };
  }, [pathname, router]);

  return null;
}
