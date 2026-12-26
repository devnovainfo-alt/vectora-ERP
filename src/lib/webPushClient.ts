import type { PushCategory } from "@/lib/pushCategories";

type Result = { success: true } | { success: false; error: string };
type Status =
  | { success: true; publicKey: string; enabled: boolean; categories: PushCategory[] }
  | { success: false; error: string };

async function request<T>(body: Record<string, unknown>): Promise<T> {
  const response = await fetch("/api/push", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    credentials: "same-origin",
    cache: "no-store",
    body: JSON.stringify(body),
  });
  try {
    return (await response.json()) as T;
  } catch {
    throw new Error("Impossible de configurer les notifications push.");
  }
}

export const getPushStatusAction = (endpoint?: string | null) =>
  request<Status>({ action: "status", endpoint });

export const subscribePushAction = (subscription: { endpoint: string; keys: { p256dh: string; auth: string } }) =>
  request<Result>({ action: "subscribe", subscription });

export const unsubscribePushAction = (endpoint: string) =>
  request<Result>({ action: "unsubscribe", endpoint });

export const updatePushPreferencesAction = (endpoint: string, categories: PushCategory[]) =>
  request<Result>({ action: "preferences", endpoint, categories });

export const sendTestPushAction = (endpoint: string) =>
  request<Result>({ action: "test", endpoint });
