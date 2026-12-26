"use client";

import React, { useEffect, useState } from "react";
import { BellRing } from "lucide-react";
import {
  getPushStatusAction,
  sendTestPushAction,
  subscribePushAction,
  unsubscribePushAction,
  updatePushPreferencesAction,
} from "@/lib/webPushClient";
import { PUSH_CATEGORIES, type PushCategory } from "@/lib/pushCategories";
import { REMINDERS_DISABLED_KEY } from "@/components/layout/CalendarReminders";
import { DesktopPushNotificationControls, desktopNotificationDevice } from "@/components/layout/DesktopPushNotificationControls";
import { AndroidPushNotificationControls, androidNotificationMode } from "@/components/layout/AndroidPushNotificationControls";

export const PUSH_STORAGE_KEY = "vectora_push_categories";

function rememberCategories(categories: PushCategory[] | null) {
  try {
    if (categories) localStorage.setItem(PUSH_STORAGE_KEY, JSON.stringify(categories));
    else localStorage.removeItem(PUSH_STORAGE_KEY);
  } catch {
    // Local storage may be unavailable.
  }
}

function decodeKey(value: string): Uint8Array<ArrayBuffer> {
  const padded = value + "=".repeat((4 - (value.length % 4)) % 4);
  const raw = atob(padded.replace(/-/g, "+").replace(/_/g, "/"));
  const bytes = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
  return bytes;
}

function sameKey(existing: ArrayBuffer | null | undefined, expected: Uint8Array): boolean {
  if (!existing) return true;
  const bytes = new Uint8Array(existing);
  return bytes.length === expected.length && bytes.every((byte, i) => byte === expected[i]);
}

async function getRegistration(): Promise<ServiceWorkerRegistration> {
  await navigator.serviceWorker.register("/sw.js", { scope: "/", updateViaCache: "none" });
  return Promise.race([
    navigator.serviceWorker.ready,
    new Promise<ServiceWorkerRegistration>((_, reject) =>
      setTimeout(() => reject(new Error("Le service de notifications ne répond pas. Rechargez la page et réessayez.")), 30000)
    ),
  ]);
}

function supported() {
  return window.isSecureContext && "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
}

const subscribeDesktop = () => () => {};

export function PushNotificationControls() {
  const desktopDevice = React.useSyncExternalStore(subscribeDesktop, desktopNotificationDevice, () => null);
  const android = React.useSyncExternalStore(subscribeDesktop, androidNotificationMode, () => null);
  if (desktopDevice) return <DesktopPushNotificationControls device={desktopDevice} />;
  if (android) return <AndroidPushNotificationControls updateRequired={android === "update"} />;
  return <BrowserPushNotificationControls />;
}

function BrowserPushNotificationControls() {
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [available, setAvailable] = useState(true);
  const [enabled, setEnabled] = useState(false);
  const [publicKey, setPublicKey] = useState("");
  const [categories, setCategories] = useState<PushCategory[]>(PUSH_CATEGORIES.map((c) => c.key));
  const [error, setError] = useState("");
  const [info, setInfo] = useState("");

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        if (!supported()) {
          const ios = /iPad|iPhone|iPod/.test(navigator.userAgent);
          setAvailable(false);
          setInfo(
            ios
              ? "Sur iPhone et iPad, ajoutez le CRM à l'écran d'accueil depuis Safari, puis ouvrez-le depuis son icône pour activer les notifications push."
              : "Les notifications push nécessitent un navigateur compatible et une connexion sécurisée."
          );
          return;
        }
        const registration = await getRegistration();
        const subscription = await registration.pushManager.getSubscription();
        const status = await getPushStatusAction(subscription?.endpoint || null);
        if (cancelled) return;
        if (!status.success) throw new Error(status.error);
        const active = status.enabled && Notification.permission === "granted";
        setPublicKey(status.publicKey);
        setEnabled(active);
        setCategories(status.categories);
        rememberCategories(active ? status.categories : null);
        if (Notification.permission === "denied") {
          setError("Les notifications sont bloquées. Autorisez-les dans les paramètres de ce site dans votre navigateur.");
        }
      } catch (err) {
        if (!cancelled) setError(err instanceof Error ? err.message : "Impossible de charger les notifications push.");
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const run = async (work: () => Promise<void>) => {
    if (busy) return;
    setBusy(true);
    setError("");
    setInfo("");
    try {
      if (!navigator.onLine) throw new Error("Connectez-vous à Internet pour modifier les notifications push.");
      await work();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Une erreur est survenue.");
    } finally {
      setBusy(false);
    }
  };

  const enable = () => {
    if (busy) return;
    // Request permission directly from the click, as required by Safari.
    const permission = Notification.requestPermission();
    void run(async () => {
      const result = await permission;
      if (result !== "granted") {
        throw new Error(
          result === "denied"
            ? "Les notifications sont bloquées. Autorisez-les dans les paramètres de ce site dans votre navigateur."
            : "Autorisez les notifications pour les activer sur cet appareil."
        );
      }
      const registration = await getRegistration();
      let key = publicKey;
      let subscription = await registration.pushManager.getSubscription();
      if (!key) {
        const status = await getPushStatusAction(subscription?.endpoint || null);
        if (!status.success) throw new Error(status.error);
        key = status.publicKey;
        setPublicKey(key);
      }
      const applicationServerKey = decodeKey(key);
      if (subscription && !sameKey(subscription.options.applicationServerKey, applicationServerKey)) {
        await subscription.unsubscribe();
        subscription = null;
      }
      if (!subscription) {
        subscription = await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey });
      }
      const json = subscription.toJSON();
      if (!json.endpoint || !json.keys?.p256dh || !json.keys?.auth) {
        throw new Error("Le navigateur n'a pas fourni un abonnement valide.");
      }
      const saved = await subscribePushAction({
        endpoint: json.endpoint,
        keys: { p256dh: json.keys.p256dh, auth: json.keys.auth },
      });
      if (!saved.success) {
        await subscription.unsubscribe().catch(() => false);
        throw new Error(saved.error);
      }
      const all = PUSH_CATEGORIES.map((c) => c.key);
      setEnabled(true);
      setCategories(all);
      rememberCategories(all);
      try {
        localStorage.removeItem(REMINDERS_DISABLED_KEY);
      } catch {
        // Local storage may be unavailable.
      }
      window.dispatchEvent(new Event("crm:push-settings-changed"));
      setInfo("Notifications push activées sur cet appareil.");
    });
  };

  const currentSubscription = async () => {
    const registration = await getRegistration();
    const subscription = await registration.pushManager.getSubscription();
    if (!subscription) {
      setEnabled(false);
      rememberCategories(null);
      throw new Error("Réactivez les notifications push sur cet appareil.");
    }
    return subscription;
  };

  const disable = () =>
    run(async () => {
      const registration = await getRegistration();
      const subscription = await registration.pushManager.getSubscription();
      if (subscription) {
        const result = await unsubscribePushAction(subscription.endpoint);
        if (!result.success) throw new Error(result.error);
        await subscription.unsubscribe();
      }
      const displayed = await registration.getNotifications();
      displayed.forEach((notification) => notification.close());
      setEnabled(false);
      rememberCategories(null);
      try {
        localStorage.setItem(REMINDERS_DISABLED_KEY, "1");
      } catch {
        // Local storage may be unavailable.
      }
      window.dispatchEvent(new Event("crm:push-settings-changed"));
      setInfo("Notifications push désactivées sur cet appareil.");
    });

  const test = () =>
    run(async () => {
      const subscription = await currentSubscription();
      const result = await sendTestPushAction(subscription.endpoint);
      if (!result.success) throw new Error(result.error);
      setInfo("Notification de test envoyée.");
    });

  const toggleCategory = (category: PushCategory) =>
    run(async () => {
      const subscription = await currentSubscription();
      const next = categories.includes(category)
        ? categories.filter((c) => c !== category)
        : [...categories, category];
      const result = await updatePushPreferencesAction(subscription.endpoint, next);
      if (!result.success) throw new Error(result.error);
      setCategories(next);
      rememberCategories(next);
    });

  return (
    <div className="shrink-0 rounded-xl border border-neutral-800 bg-neutral-950/60 p-3 space-y-2 text-xs max-h-[45vh] overflow-y-auto">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <BellRing className={`w-4 h-4 shrink-0 ${enabled ? "text-emerald-400" : "text-cyan-400"}`} />
          <div>
            <p className="font-semibold text-neutral-100">Notifications push</p>
            <p className="text-[10px] text-neutral-400">
              {loading
                ? "Chargement..."
                : enabled
                  ? "Activées sur cet appareil"
                  : "Recevez vos alertes même lorsque le CRM est fermé"}
            </p>
          </div>
        </div>
        {available && !enabled && (
          <button
            type="button"
            onClick={enable}
            disabled={loading || busy}
            className="shrink-0 rounded-lg bg-cyan-600 hover:bg-cyan-500 px-2.5 py-1.5 text-[11px] font-semibold text-white cursor-pointer disabled:opacity-50"
          >
            {busy ? "Activation..." : "Activer"}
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
                  onChange={() => toggleCategory(category.key)}
                  className="accent-cyan-500"
                />
                {category.label}
              </label>
            ))}
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={test}
              disabled={busy}
              className="rounded-lg border border-neutral-700 px-2 py-1 text-[11px] text-neutral-200 hover:bg-neutral-800 cursor-pointer disabled:opacity-50"
            >
              Envoyer un test
            </button>
            <button
              type="button"
              onClick={disable}
              disabled={busy}
              className="rounded-lg px-2 py-1 text-[11px] text-rose-400 hover:bg-rose-500/10 cursor-pointer disabled:opacity-50"
            >
              Désactiver
            </button>
          </div>
        </>
      )}
      {available && (
        <p className="text-[10px] text-neutral-400">
          Rappel 30 minutes avant vos rendez-vous et vos tâches. Les tâches sans heure sont prévues à 09:00.
        </p>
      )}
      {error && <p role="alert" className="text-[11px] text-rose-400">{error}</p>}
      {info && <p role="status" className="text-[11px] text-neutral-300">{info}</p>}
    </div>
  );
}
