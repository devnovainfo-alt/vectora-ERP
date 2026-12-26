"use client";

import { useEffect, useState } from "react";
import { BellRing } from "lucide-react";
import { capacitor, mobilePlatform, isNativeMobile } from "@/lib/mobileWidget";
import { PUSH_CATEGORIES, type PushCategory } from "@/lib/pushCategories";

type Status = {
  enabled: boolean;
  permission: boolean;
  categories: PushCategory[];
  delivery?: "firebase" | "periodic";
  signedOut?: boolean;
};

export function androidNotificationMode(): "native" | "update" | null {
  if (typeof window === "undefined" || !isNativeMobile() || mobilePlatform() !== "android") return null;
  const cap = capacitor();
  return cap?.nativePromise && cap.isPluginAvailable?.("VectoraNotifications") ? "native" : "update";
}

export async function clearAndroidNotifications() {
  if (androidNotificationMode() !== "native") return;
  try {
    await capacitor()!.nativePromise!("VectoraNotifications", "clear", {});
  } catch {
    // The native app also clears notifications when the session changes.
  }
}

export function AndroidPushNotificationControls({ updateRequired = false }: { updateRequired?: boolean }) {
  const [status, setStatus] = useState<Status | null>(null);
  const [loading, setLoading] = useState(!updateRequired);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [info, setInfo] = useState("");
  const [download, setDownload] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      try {
        if (updateRequired) {
          const response = await fetch("/api/mobile/release", { cache: "no-store" });
          if (response.ok) {
            const release = await response.json();
            if (!cancelled) setDownload(release.androidApkUrl || null);
          }
          return;
        }
        const data: Status = await capacitor()!.nativePromise!("VectoraNotifications", "status", {});
        if (!cancelled) {
          setStatus(data);
          setError("");
        }
      } catch (err) {
        if (!cancelled) setError(err instanceof Error ? err.message : "Impossible de charger les notifications.");
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    void load();
    const visible = () => {
      if (document.visibilityState === "visible") void load();
    };
    document.addEventListener("visibilitychange", visible);
    window.addEventListener("online", load);
    return () => {
      cancelled = true;
      document.removeEventListener("visibilitychange", visible);
      window.removeEventListener("online", load);
    };
  }, [updateRequired]);

  const run = async (action: "enable" | "disable" | "preferences" | "test" | "openSettings", categories?: PushCategory[]) => {
    if (busy) return;
    setBusy(true);
    setError("");
    setInfo("");
    try {
      const data = await capacitor()!.nativePromise!(
        "VectoraNotifications",
        action,
        categories ? { categories } : {}
      );
      if (action === "test") {
        setInfo("Notification de test envoyée.");
      } else if (action !== "openSettings") {
        setStatus(data);
        if (action === "enable") setInfo("Notifications activées dans l'application Android.");
        if (action === "disable") setInfo("Notifications désactivées dans l'application Android.");
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Impossible de modifier les notifications.");
      if (action === "enable") {
        try {
          const data: Status = await capacitor()!.nativePromise!("VectoraNotifications", "status", {});
          setStatus(data);
        } catch {
          // Keep the original error.
        }
      }
    } finally {
      setBusy(false);
    }
  };

  const enabled = Boolean(status?.enabled);
  return (
    <div className="shrink-0 rounded-xl border border-neutral-800 bg-neutral-950/60 p-3 space-y-2 text-xs max-h-[45vh] overflow-y-auto">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <BellRing className={`w-4 h-4 shrink-0 ${enabled ? "text-emerald-400" : "text-cyan-400"}`} />
          <div>
            <p className="font-semibold text-neutral-100">Notifications push</p>
            <p className="text-[10px] text-neutral-400">
              {loading ? "Chargement..." : enabled ? "Activées dans l'application Android" : "Notifications Android désactivées"}
            </p>
          </div>
        </div>
        {status && !enabled && !status.signedOut && (
          <button
            type="button"
            onClick={() => void run("enable")}
            disabled={busy}
            className="shrink-0 rounded-lg bg-cyan-600 hover:bg-cyan-500 px-2.5 py-1.5 text-[11px] font-semibold text-white cursor-pointer disabled:opacity-50"
          >
            {busy ? "Activation..." : "Activer"}
          </button>
        )}
      </div>

      {updateRequired && (
        <div className="space-y-2 text-[11px] text-neutral-300">
          <p>Installez la nouvelle version de l&apos;application Android pour recevoir les notifications.</p>
          <a href={download || "/widget-bureau#android"} className="inline-block font-semibold text-cyan-400 underline">Télécharger la nouvelle version</a>
        </div>
      )}

      {enabled && status && (
        <>
          <div className="grid grid-cols-2 gap-1.5">
            {PUSH_CATEGORIES.map((category) => (
              <label key={category.key} className="flex items-center gap-1.5 text-[11px] text-neutral-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={status.categories.includes(category.key)}
                  disabled={busy}
                  onChange={() => void run(
                    "preferences",
                    status.categories.includes(category.key)
                      ? status.categories.filter((c) => c !== category.key)
                      : [...status.categories, category.key]
                  )}
                  className="accent-cyan-500"
                />
                {category.label}
              </label>
            ))}
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void run("test")}
              disabled={busy}
              className="rounded-lg border border-neutral-700 px-2 py-1 text-[11px] text-neutral-200 hover:bg-neutral-800 cursor-pointer disabled:opacity-50"
            >
              Envoyer un test
            </button>
            <button
              type="button"
              onClick={() => void run("disable")}
              disabled={busy}
              className="rounded-lg px-2 py-1 text-[11px] text-rose-400 hover:bg-rose-500/10 cursor-pointer disabled:opacity-50"
            >
              Désactiver
            </button>
          </div>
        </>
      )}

      {!updateRequired && (
        <p className="text-[10px] text-neutral-400">
          {status?.delivery === "firebase"
            ? "Recevez vos alertes même lorsque l'application est fermée."
            : "Lorsque l'application est ouverte, les alertes sont vérifiées toutes les 20 secondes. En arrière-plan, Android les vérifie au plus tôt toutes les 15 minutes et peut retarder leur réception."}
          {" "}Les notifications sont désactivées lorsque vous vous déconnectez.
        </p>
      )}
      {!updateRequired && status && !status.permission && (error || enabled) && (
        <button type="button" onClick={() => void run("openSettings")} className="text-[11px] text-cyan-400 underline">
          Ouvrir les paramètres Android
        </button>
      )}
      {error && <p role="alert" className="text-[11px] text-rose-400">{error}</p>}
      {info && <p role="status" className="text-[11px] text-neutral-300">{info}</p>}
    </div>
  );
}
