import { createHash, randomUUID } from "node:crypto";
import { after } from "next/server";
import { prisma } from "@/lib/prisma";
import { pushCategory, type PushCategory } from "@/lib/pushCategories";

const SUBSCRIPTIONS = "WebPushSubscriptions";
const SETTINGS = "WebPushSettings";

export type PushInput = {
  userId: string;
  title: string;
  message: string;
  type: string;
  link?: string | null;
  tag?: string;
};

export type StoredPushSubscription = {
  _id: string;
  userId: string;
  endpoint: string;
  keys: { p256dh: string; auth: string };
  categories: PushCategory[];
  createdAt: string;
};

type Vapid = { publicKey: string; privateKey: string };

export function pushEndpointId(endpoint: string) {
  return createHash("sha256").update(endpoint).digest("hex");
}

export async function pushCommand(data: Record<string, any>): Promise<any> {
  const result: any = await prisma.$runCommandRaw(data);
  if (result?.ok === 0 || result?.writeErrors?.length || result?.writeConcernError) {
    throw new Error("Impossible d'accéder aux paramètres des notifications push.");
  }
  return result;
}

export async function findPushDocuments(collection: string, filter: Record<string, any>): Promise<any[]> {
  const rows: any[] = [];
  let result = await pushCommand({ find: collection, filter, batchSize: 500 });
  rows.push(...(result?.cursor?.firstBatch || []));
  while (result?.cursor?.id && String(result.cursor.id?.$numberLong ?? result.cursor.id) !== "0") {
    result = await pushCommand({ getMore: result.cursor.id, collection });
    rows.push(...(result.cursor?.nextBatch || []));
  }
  return rows;
}

export function getPushSubscriptions(filter: Record<string, any>): Promise<StoredPushSubscription[]> {
  return findPushDocuments(SUBSCRIPTIONS, filter);
}

export function isAllowedPushEndpoint(endpoint: string): boolean {
  try {
    const url = new URL(endpoint);
    if (url.protocol !== "https:" || url.username || url.password || url.port) return false;
    const host = url.hostname.toLowerCase();
    return (
      host === "fcm.googleapis.com" ||
      host === "android.googleapis.com" ||
      host === "updates.push.services.mozilla.com" ||
      host === "push.services.mozilla.com" ||
      host === "web.push.apple.com" ||
      host.endsWith(".push.apple.com") ||
      host.endsWith(".notify.windows.com")
    );
  } catch {
    return false;
  }
}

export function safePushLink(link?: string | null): string {
  if (!link || !link.startsWith("/") || link.startsWith("//") || link.includes("\\")) return "/dashboard";
  try {
    const url = new URL(link, "https://crm.local");
    if (url.origin !== "https://crm.local") return "/dashboard";
    return url.pathname + url.search + url.hash;
  } catch {
    return "/dashboard";
  }
}

let cachedVapid: Promise<Vapid> | null = null;

export function getVapidKeys(): Promise<Vapid> {
  if (!cachedVapid) {
    cachedVapid = (async () => {
      const publicKey = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY || process.env.VAPID_PUBLIC_KEY;
      const privateKey = process.env.VAPID_PRIVATE_KEY;
      if (publicKey && privateKey) return { publicKey, privateKey };

      const existing = await findPushDocuments(SETTINGS, { _id: "vapid" });
      if (existing[0]?.publicKey && existing[0]?.privateKey) {
        return { publicKey: existing[0].publicKey, privateKey: existing[0].privateKey };
      }

      const { generateVAPIDKeys } = await import("web-push");
      const generated = generateVAPIDKeys();
      try {
        await pushCommand({
          update: SETTINGS,
          updates: [{
            q: { _id: "vapid" },
            u: { $setOnInsert: { publicKey: generated.publicKey, privateKey: generated.privateKey } },
            upsert: true,
          }],
        });
      } catch (error) {
        const concurrent = await findPushDocuments(SETTINGS, { _id: "vapid" });
        if (!concurrent[0]) throw error;
      }
      const saved = await findPushDocuments(SETTINGS, { _id: "vapid" });
      if (!saved[0]?.publicKey || !saved[0]?.privateKey) {
        throw new Error("Impossible d'initialiser les notifications push.");
      }
      return { publicKey: saved[0].publicKey, privateKey: saved[0].privateKey };
    })().catch((error) => {
      cachedVapid = null;
      throw error;
    });
  }
  return cachedVapid;
}

export async function removePushSubscription(id: string, userId?: string) {
  await pushCommand({
    delete: SUBSCRIPTIONS,
    deletes: [{ q: { _id: id, ...(userId ? { userId } : {}) }, limit: 1 }],
  });
}

export async function savePushSubscription(subscription: StoredPushSubscription) {
  await pushCommand({
    update: SUBSCRIPTIONS,
    updates: [{
      q: { _id: subscription._id },
      u: {
        $set: {
          userId: subscription.userId,
          endpoint: subscription.endpoint,
          keys: subscription.keys,
          categories: subscription.categories,
          createdAt: subscription.createdAt,
        },
      },
      upsert: true,
    }],
  });
}

export async function updatePushCategories(id: string, userId: string, categories: PushCategory[]) {
  await pushCommand({
    update: SUBSCRIPTIONS,
    updates: [{ q: { _id: id, userId }, u: { $set: { categories } } }],
  });
}

export async function sendPushToSubscription(subscription: StoredPushSubscription, notification: PushInput) {
  if (!isAllowedPushEndpoint(subscription.endpoint)) {
    await removePushSubscription(subscription._id);
    return false;
  }
  try {
    const [{ sendNotification }, vapid] = await Promise.all([import("web-push"), getVapidKeys()]);
    const payload = JSON.stringify({
      title: notification.title.slice(0, 160),
      body: notification.message.slice(0, 500),
      url: safePushLink(notification.link),
      tag: notification.tag || randomUUID(),
      type: notification.type,
    });
    await sendNotification(
      { endpoint: subscription.endpoint, keys: subscription.keys },
      payload,
      {
        TTL: 60 * 60 * 24,
        urgency: "high",
        timeout: 8000,
        vapidDetails: { subject: "https://erp.boostera.digital", ...vapid },
      }
    );
    return true;
  } catch (error: any) {
    if (error?.statusCode === 404 || error?.statusCode === 410) {
      await removePushSubscription(subscription._id, subscription.userId).catch(() => undefined);
    } else {
      console.warn("Échec d'envoi d'une notification push :", error?.statusCode || error?.message || "Erreur inconnue");
    }
    return false;
  }
}

export async function deliverPushNotifications(notifications: PushInput[]) {
  if (!notifications.length) return;
  const { deliverDesktopNotifications } = await import("@/lib/desktopPush");
  await deliverDesktopNotifications(notifications);
  const { deliverAndroidNotifications } = await import("@/lib/androidPush");
  await deliverAndroidNotifications(notifications);
  const userIds = [...new Set(notifications.map((n) => n.userId))];
  const subscriptions = await getPushSubscriptions({ userId: { $in: userIds } });
  if (!subscriptions.length) return;

  const active = await prisma.user.findMany({
    where: { id: { in: [...new Set(subscriptions.map((s) => s.userId))] }, isActive: true },
    select: { id: true },
  });
  const activeIds = new Set(active.map((u) => u.id));
  const jobs: (() => Promise<boolean>)[] = [];
  for (const notification of notifications) {
    if (!activeIds.has(notification.userId)) continue;
    const category = pushCategory(notification.type);
    for (const subscription of subscriptions) {
      if (subscription.userId === notification.userId && subscription.categories?.includes(category)) {
        jobs.push(() => sendPushToSubscription(subscription, notification));
      }
    }
  }
  for (let i = 0; i < jobs.length; i += 10) {
    await Promise.allSettled(jobs.slice(i, i + 10).map((job) => job()));
  }
}

export async function queuePushNotifications(notifications: PushInput[]) {
  if (!notifications.length) return;
  const work = async () => {
    try {
      await deliverPushNotifications(notifications);
    } catch (error) {
      console.warn("Échec des notifications push :", error instanceof Error ? error.message : error);
    }
  };
  try {
    after(work);
  } catch {
    await work();
  }
}
