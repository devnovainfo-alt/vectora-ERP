"use client";

import { useEffect, useState } from "react";
import { compareSemver, type MobileReleaseInfo } from "@/lib/mobile-release";

const REVISION_KEY = "vectora-content-revision";
const CACHE_NAME = "vectora-offline-v1";

type CapacitorBridge = {
  isNativePlatform?: () => boolean;
  getPlatform?: () => string;
  Plugins?: {
    App?: {
      getInfo?: () => Promise<{ version?: string }>;
    };
    VectoraUpdate?: {
      installApk?: (options: { url: string }) => Promise<void>;
      openUrl?: (options: { url: string }) => Promise<void>;
    };
  };
};

function getCapacitor(): CapacitorBridge | null {
  if (typeof window === "undefined") return null;
  return (window as Window & { Capacitor?: CapacitorBridge }).Capacitor || null;
}

async function clearOfflineCaches() {
  if ("serviceWorker" in navigator) {
    const registrations = await navigator.serviceWorker.getRegistrations();
    await Promise.all(registrations.map((registration) => registration.update().catch(() => undefined)));
  }
  if ("caches" in window) {
    await caches.delete(CACHE_NAME).catch(() => undefined);
  }
}

export function MobileUpdateWatcher() {
  const [nativePrompt, setNativePrompt] = useState<{
    required: boolean;
    message: string;
    actionLabel?: string;
    onAction?: () => void;
  } | null>(null);

  useEffect(() => {
    const capacitor = getCapacitor();
    if (!capacitor?.isNativePlatform?.()) return;

    let cancelled = false;

    const checkForUpdates = async () => {
      try {
        const response = await fetch("/api/mobile/release", { cache: "no-store" });
        if (!response.ok) return;
        const release = (await response.json()) as MobileReleaseInfo;
        if (cancelled) return;

        const platform = capacitor.getPlatform?.() === "ios" ? "ios" : "android";
        const nativeInfo = await capacitor.Plugins?.App?.getInfo?.().catch(() => undefined);
        const installedVersion = nativeInfo?.version || "1.0.0";
        const minVersion = release.minNativeVersion[platform];
        const latestVersion = release.latestNativeVersion[platform];

        if (compareSemver(installedVersion, minVersion) < 0) {
          const storeUrl = platform === "ios" ? release.iosStoreUrl : release.androidApkUrl;
          setNativePrompt({
            required: true,
            message:
              platform === "ios"
                ? "Cette version de l'application iOS est trop ancienne. Installez la nouvelle version depuis l'App Store ou TestFlight."
                : "Cette version de l'application Android est trop ancienne. Installez le nouvel APK pour continuer.",
            actionLabel: storeUrl ? "Mettre à jour" : undefined,
            onAction: storeUrl
              ? () => {
                  if (platform === "android") {
                    capacitor.Plugins?.VectoraUpdate?.installApk?.({ url: storeUrl }).catch(() => undefined);
                  } else {
                    capacitor.Plugins?.VectoraUpdate?.openUrl?.({ url: storeUrl }).catch(() => undefined);
                  }
                }
              : undefined,
          });
          return;
        }

        if (compareSemver(installedVersion, latestVersion) < 0) {
          const storeUrl = platform === "ios" ? release.iosStoreUrl : release.androidApkUrl;
          setNativePrompt({
            required: false,
            message:
              platform === "ios"
                ? "Une nouvelle version iOS est disponible. Les pages de l'ERP se mettent déjà à jour toutes seules."
                : "Une nouvelle version Android est disponible. Les pages de l'ERP se mettent déjà à jour toutes seules.",
            actionLabel: storeUrl ? "Installer" : undefined,
            onAction: storeUrl
              ? () => {
                  if (platform === "android") {
                    capacitor.Plugins?.VectoraUpdate?.installApk?.({ url: storeUrl }).catch(() => undefined);
                  } else {
                    capacitor.Plugins?.VectoraUpdate?.openUrl?.({ url: storeUrl }).catch(() => undefined);
                  }
                }
              : undefined,
          });
        } else {
          setNativePrompt(null);
        }

        const previousRevision = localStorage.getItem(REVISION_KEY);
        if (previousRevision && previousRevision !== release.contentRevision) {
          localStorage.setItem(REVISION_KEY, release.contentRevision);
          await clearOfflineCaches();
          window.location.reload();
          return;
        }
        localStorage.setItem(REVISION_KEY, release.contentRevision);
      } catch {
        // The ERP stays usable if the release check fails.
      }
    };

    checkForUpdates().catch(() => undefined);
    const interval = window.setInterval(() => {
      checkForUpdates().catch(() => undefined);
    }, 60_000);
    const onVisible = () => {
      if (document.visibilityState === "visible") {
        checkForUpdates().catch(() => undefined);
      }
    };
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("focus", onVisible);

    return () => {
      cancelled = true;
      window.clearInterval(interval);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("focus", onVisible);
    };
  }, []);

  if (!nativePrompt) return null;

  return (
    <div className="fixed inset-x-0 bottom-0 z-[90] p-3">
      <div className="mx-auto max-w-lg rounded-2xl border border-neutral-700 bg-neutral-950/95 p-4 text-sm text-neutral-100 shadow-2xl">
        <p className="font-semibold">{nativePrompt.required ? "Mise à jour de l'application requise" : "Mise à jour de l'application"}</p>
        <p className="mt-1 text-neutral-300">{nativePrompt.message}</p>
        <div className="mt-3 flex justify-end gap-2">
          {!nativePrompt.required && (
            <button
              type="button"
              className="rounded-lg px-3 py-1.5 text-neutral-300"
              onClick={() => setNativePrompt(null)}
            >
              Plus tard
            </button>
          )}
          {nativePrompt.actionLabel && nativePrompt.onAction && (
            <button
              type="button"
              className="rounded-lg bg-indigo-600 px-3 py-1.5 font-semibold text-white"
              onClick={nativePrompt.onAction}
            >
              {nativePrompt.actionLabel}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
