import { createHash, createSign, randomUUID } from "node:crypto";
import { prisma } from "@/lib/prisma";
import { pushCategory, type PushCategory } from "@/lib/pushCategories";
import { findPushDocuments, pushCommand, safePushLink, type PushInput } from "@/lib/webPush";

export const ANDROID_PUSH_DEVICES = "AndroidPushDevices";
const DAY = 24 * 60 * 60 * 1000;

export type AndroidNotification = {
  id: string;
  title: string;
  message: string;
  url: string;
  type: string;
  createdAt: number;
};

export type AndroidPushDevice = {
  _id: string;
  userId: string;
  session: string;
  expiresAt: number;
  enabled: boolean;
  categories: PushCategory[];
  fcmToken: string;
  queue: AndroidNotification[];
  updatedAt: number;
};

type ServiceAccount = { project_id: string; client_email: string; private_key: string };
type FirebaseClient = { projectId: string; applicationId: string; apiKey: string; senderId: string };

export function androidHash(value: string) {
  return createHash("sha256").update(value).digest("hex");
}

export function androidDeviceId(device: string) {
  return androidHash(`android:${device}`);
}

export function androidSessionHash(token: string) {
  return androidHash(token);
}

function parseJson(value?: string): any {
  if (!value) return null;
  try {
    const text = value.trim();
    return JSON.parse(text.startsWith("{") ? text : Buffer.from(text, "base64").toString("utf8"));
  } catch {
    return null;
  }
}

function firebaseConfig(): { account: ServiceAccount; client: FirebaseClient } | null {
  const account = parseJson(process.env.FIREBASE_SERVICE_ACCOUNT);
  if (
    !account ||
    typeof account.project_id !== "string" ||
    !/^[a-zA-Z0-9-]+$/.test(account.project_id) ||
    typeof account.client_email !== "string" ||
    typeof account.private_key !== "string"
  ) return null;

  const config = parseJson(process.env.FIREBASE_ANDROID_CONFIG);
  let client: FirebaseClient | null = null;
  if (config) {
    const entry = Array.isArray(config.client)
      ? config.client.find((c: any) => c?.client_info?.android_client_info?.package_name === "digital.vectora.erp")
      : null;
    if (entry) {
      client = {
        projectId: String(config.project_info?.project_id || ""),
        applicationId: String(entry.client_info?.mobilesdk_app_id || ""),
        apiKey: String(entry.api_key?.[0]?.current_key || ""),
        senderId: String(config.project_info?.project_number || ""),
      };
    }
  } else {
    const applicationId = process.env.FIREBASE_ANDROID_APP_ID || "";
    client = {
      projectId: account.project_id,
      applicationId,
      apiKey: process.env.FIREBASE_ANDROID_API_KEY || "",
      senderId: process.env.FIREBASE_MESSAGING_SENDER_ID || applicationId.split(":")[1] || "",
    };
  }
  if (!client || client.projectId !== account.project_id || !client.applicationId || !client.apiKey || !client.senderId) {
    return null;
  }
  return {
    account: { ...account, private_key: account.private_key.replace(/\\n/g, "\n") },
    client,
  };
}

export function androidFirebaseClient(): FirebaseClient | null {
  return firebaseConfig()?.client || null;
}

let accessToken: { key: string; token: string; expires: number } | null = null;

async function getAccessToken(account: ServiceAccount) {
  const key = androidHash(`${account.project_id}:${account.client_email}:${account.private_key}`);
  if (accessToken && accessToken.key === key && accessToken.expires > Date.now() + 60000) return accessToken.token;
  const now = Math.floor(Date.now() / 1000);
  const encode = (value: unknown) => Buffer.from(JSON.stringify(value)).toString("base64url");
  const unsigned = `${encode({ alg: "RS256", typ: "JWT" })}.${encode({
    iss: account.client_email,
    scope: "https://www.googleapis.com/auth/firebase.messaging",
    aud: "https://oauth2.googleapis.com/token",
    iat: now,
    exp: now + 3600,
  })}`;
  const signer = createSign("RSA-SHA256");
  signer.update(unsigned);
  signer.end();
  const assertion = `${unsigned}.${signer.sign(account.private_key).toString("base64url")}`;
  const response = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
      assertion,
    }),
    signal: AbortSignal.timeout(8000),
  });
  if (!response.ok) throw new Error(`Firebase authentication failed (${response.status})`);
  const data = await response.json();
  if (typeof data.access_token !== "string") throw new Error("Firebase authentication failed");
  accessToken = {
    key,
    token: data.access_token,
    expires: Date.now() + Number(data.expires_in || 3600) * 1000,
  };
  return accessToken.token;
}

export async function getAndroidPushDevice(id: string): Promise<AndroidPushDevice | undefined> {
  return (await findPushDocuments(ANDROID_PUSH_DEVICES, { _id: id }))[0];
}

export function androidDeviceMatches(device: AndroidPushDevice | undefined, userId: string, session: string): device is AndroidPushDevice {
  return Boolean(device && device.userId === userId && device.session === session);
}

export async function removeAndroidPushSession(token: string | undefined) {
  if (!token) return;
  try {
    await pushCommand({
      delete: ANDROID_PUSH_DEVICES,
      deletes: [{ q: { session: androidSessionHash(token) }, limit: 0 }],
    });
  } catch (error) {
    console.warn("Impossible de désactiver les notifications Android :", error instanceof Error ? error.message : error);
  }
}

async function activeUsers(userIds: string[]) {
  if (!userIds.length) return new Set<string>();
  const users = await prisma.user.findMany({
    where: {
      id: { in: userIds },
      isActive: true,
      emailVerified: true,
      status: { notIn: ["PENDING", "EMAIL_UNVERIFIED", "REJECTED", "SUSPENDED", "ARCHIVED"] },
    },
    select: { id: true },
  });
  return new Set(users.map((u) => u.id));
}

export async function androidPushUsers(): Promise<string[]> {
  const devices: AndroidPushDevice[] = await findPushDocuments(ANDROID_PUSH_DEVICES, {
    enabled: true,
    expiresAt: { $gt: Date.now() },
  });
  return [...new Set(devices.map((d) => d.userId))];
}

export function pendingAndroidNotifications(device: AndroidPushDevice): AndroidNotification[] {
  if (!device.enabled) return [];
  return (device.queue || [])
    .filter((n) => Number(n.createdAt) >= Date.now() - DAY)
    .filter((n) => n.type === "__TEST__" || device.categories?.includes(pushCategory(n.type)))
    .slice(0, 20);
}

async function sendFirebase(device: AndroidPushDevice): Promise<boolean> {
  const config = firebaseConfig();
  if (!config || !device.fcmToken) return false;
  try {
    const token = await getAccessToken(config.account);
    // The phone retrieves notification content using its own authenticated session.
    const response = await fetch(
      `https://fcm.googleapis.com/v1/projects/${encodeURIComponent(config.account.project_id)}/messages:send`,
      {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          message: {
            token: device.fcmToken,
            data: { type: "vectora-notifications", session: device.session },
            android: { priority: "HIGH", ttl: "86400s", collapse_key: "vectora-notifications" },
          },
        }),
        signal: AbortSignal.timeout(8000),
      }
    );
    if (response.ok) return true;
    const body: any = await response.json().catch(() => null);
    const unregistered = Array.isArray(body?.error?.details) &&
      body.error.details.some((d: any) => d?.errorCode === "UNREGISTERED");
    if (unregistered) {
      await pushCommand({
        update: ANDROID_PUSH_DEVICES,
        updates: [{
          q: { _id: device._id, session: device.session, fcmToken: device.fcmToken },
          u: { $set: { fcmToken: "" } },
        }],
      });
    }
    if (response.status === 401) accessToken = null;
    console.warn("Échec de l'envoi Firebase Android :", response.status);
    return false;
  } catch (error) {
    console.warn("Échec de l'envoi Firebase Android :", error instanceof Error ? error.message : error);
    return false;
  }
}

export async function queueAndroidNotifications(notifications: PushInput[], onlyDevice?: string) {
  if (!notifications.length) return { queued: 0, pushed: 0 };
  const now = Date.now();
  const devices: AndroidPushDevice[] = await findPushDocuments(ANDROID_PUSH_DEVICES, {
    userId: { $in: [...new Set(notifications.map((n) => n.userId))] },
    enabled: true,
    expiresAt: { $gt: now },
    ...(onlyDevice ? { _id: onlyDevice } : {}),
  });
  if (!devices.length) return { queued: 0, pushed: 0 };
  const active = await activeUsers([...new Set(devices.map((d) => d.userId))]);
  const targets: AndroidPushDevice[] = [];

  for (const device of devices) {
    if (!active.has(device.userId)) continue;
    const items: AndroidNotification[] = notifications
      .filter((n) => n.userId === device.userId && (onlyDevice || device.categories?.includes(pushCategory(n.type))))
      .map((n) => ({
        id: randomUUID(),
        title: (n.title || "VECTORA DIGITAL").slice(0, 160),
        message: (n.message || "").slice(0, 500),
        url: safePushLink(n.link),
        type: n.type || "SYSTEM",
        createdAt: now,
      }));
    if (!items.length) continue;
    const result = await pushCommand({
      update: ANDROID_PUSH_DEVICES,
      updates: [{
        q: { _id: device._id, userId: device.userId, enabled: true, session: device.session },
        u: { $push: { queue: { $each: items.slice(-100), $slice: -100 } } },
      }],
    });
    if (Number(result?.n ?? result?.matchedCount ?? 0) > 0) targets.push(device);
  }

  let pushed = 0;
  for (let i = 0; i < targets.length; i += 10) {
    const results = await Promise.all(targets.slice(i, i + 10).map(sendFirebase));
    pushed += results.filter(Boolean).length;
  }
  return { queued: targets.length, pushed };
}

export async function deliverAndroidNotifications(notifications: PushInput[]) {
  try {
    await queueAndroidNotifications(notifications);
  } catch (error) {
    console.warn("Échec des notifications de l'application Android :", error instanceof Error ? error.message : error);
  }
}
