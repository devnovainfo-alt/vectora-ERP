"use client";

import { useEffect, useState } from "react";
import { BellRing } from "lucide-react";
import { sendDesktopMessage } from "@/lib/desktop-bridge";
import { PUSH_CATEGORIES, type PushCategory } from "@/lib/pushCategories";

export function desktopNotificationDevice(): string | null {
  if (typeof window === "undefined") return null;
  const device = (window as Window & { vectoraDesktopNotifications?: unknown }).vectoraDesktopNotifications;
  return typeof device === "string" && /^[a-f0-9]{32}$/.test(device) ? device : null;
}

export function DesktopPushNotificationControls({ device }: { device: string }) {
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [enabled, setEnabled] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [categories, setCategories] = useState<PushCategory[]>([]);
  const [error, setError] = useState("");
  const [info, setInfo] = useState("");

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      try {
        const response = await fetch("/api/desktop/notifications", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          credentials: "same-origin",
          cache: "no-store",
          body: JSON.stringify({ action: "status", device }),
        });
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || "Impossible de charger les notifications.");
        if (cancelled) return;
        setEnabled(Boolean(data.enabled));
        setCategories(data.categories || []);
        setLoaded(true);
        setError("");
      } catch (err) {
        if (!cancelled) setError(err instanceof Error ? err.message : "Impossible de charger les notifications.");
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    void load();
    window.addEventListener("vectora-desktop-notifications", load);
    window.addEventListener("vectora-desktop-reconnect", load);
    return () => {
      cancelled = true;
      window.removeEventListener("vectora-desktop-notifications", load);
      window.removeEventListener("vectora-desktop-reconnect", load);
    };
  }, [device]);

  const run = async (action: "enable" | "disable" | "preferences" | "test", next?: PushCategory[]) => {
    if (busy) return;
    setBusy(true);
    setError("");
    setInfo("");
    try {
      const response = await fetch("/api/desktop/notifications", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        cache: "no-store",
        body: JSON.stringify({ action, device, ...(next ? { categories: next } : {}) }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Impossible de modifier les notifications.");
      if (action === "test") {
        setInfo("Notification de test envoyée.");
      } else {
        setEnabled(Boolean(data.enabled));
        setCategories(data.categories || []);
        sendDesktopMessage({ type: "notifications" });
        if (action === "enable") setInfo("Notifications activées dans l'application Windows.");
        if (action === "disable") setInfo("Notifications désactivées dans l'application Windows.");
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Impossible de modifier les notifications.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="shrink-0 rounded-xl border border-neutral-800 bg-neutral-950/60 p-3 space-y-2 text-xs max-h-[45vh] overflow-y-auto">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <BellRing className={`w-4 h-4 shrink-0 ${enabled ? "text-emerald-400" : "text-cyan-400"}`} />
          <div>
            <p className="font-semibold text-neutral-100">Notifications push</p>
            <p className="text-[10px] text-neutral-400">
              {loading ? "Chargement..." : enabled ? "Activées dans l'application Windows" : "Notifications Windows désactivées"}
            </p>
          </div>
        </div>
        {loaded && !enabled && (
          <button
            type="button"
            onClick={() => void run("enable")}
            disabled={busy}
            className="shrink-0 rounded-lg bg-cyan-600 hover:bg-cyan-500 px-2.5 py-1.5 text-[11px] font-semibold text-white cursor-pointer disabled:opacity-50"
          >
            Activer
          </button>
        )}
      </div>
      {enabled && (
        <>
          <div className="grid grid-cols-2 gap-1.5">
            {PUSH_CATEGORIES.map((category) => (
              <label key={category.key} className="flex items-center gap-1.5 text-[11px] text-neutral-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={categories.includes(category.key)}
                  disabled={busy}
                  onChange={() => void run(
                    "preferences",
                    categories.includes(category.key)
                      ? categories.filter((c) => c !== category.key)
                      : [...categories, category.key]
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
              className="rounded-lg border border-neutral-700 px-2 py-1 text-[11px] text-neutral-200 hover:bg-neutral-800 cursor-pointer"
            >
              Envoyer un test
            </button>
            <button
              type="button"
              onClick={() => void run("disable")}
              disabled={busy}
              className="rounded-lg px-2 py-1 text-[11px] text-rose-400 hover:bg-rose-500/10 cursor-pointer"
            >
              Désactiver
            </button>
          </div>
        </>
      )}
      <p className="text-[10px] text-neutral-400">
        Rappel 30 minutes avant vos rendez-vous et vos tâches. Les notifications restent actives lorsque l&apos;application est réduite dans la zone de notification Windows.
      </p>
      {error && <p role="alert" className="text-[11px] text-rose-400">{error}</p>}
      {info && <p role="status" className="text-[11px] text-neutral-300">{info}</p>}
    </div>
  );
}
