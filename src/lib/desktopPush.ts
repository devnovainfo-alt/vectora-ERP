import { createHash, randomUUID } from "node:crypto";
import { prisma } from "@/lib/prisma";
import { PUSH_CATEGORIES, pushCategory, type PushCategory } from "@/lib/pushCategories";
import { findPushDocuments, pushCommand, safePushLink, type PushInput } from "@/lib/webPush";

export const DESKTOP_PUSH_DEVICES = "DesktopPushDevices";
const DAY = 24 * 60 * 60 * 1000;
const INACTIVE = 30 * DAY;

export type DesktopNotification = {
  id: string;
  title: string;
  message: string;
  url: string;
  type: string;
  createdAt: number;
};

export type DesktopPushDevice = {
  _id: string;
  userId: string;
  session: string;
  enabled: boolean;
  categories: PushCategory[];
  queue: DesktopNotification[];
  updatedAt: number;
};

const listeners = new Map<string, Set<() => void>>();

function hash(value: string) {
  return createHash("sha256").update(value).digest("hex");
}

export function desktopDeviceId(userId: string, device: string) {
  return hash(`${userId}:${device}`);
}

export function desktopSessionHash(req: Request) {
  const cookie = req.headers.get("cookie") || "";
  const token = cookie.split(";").map((part) => part.trim()).find((part) => part.startsWith("boostera_session="));
  return hash(token ? token.slice("boostera_session=".length) : "");
}

export function validDesktopDevice(value: unknown): value is string {
  return typeof value === "string" && /^[a-f0-9]{32}$/.test(value);
}

export function signalDesktopNotifications(userId: string) {
  for (const listener of listeners.get(userId) || []) listener();
}

export async function getDesktopPushDevice(id: string, userId: string): Promise<DesktopPushDevice | undefined> {
  return (await findPushDocuments(DESKTOP_PUSH_DEVICES, { _id: id, userId }))[0];
}

export async function registerDesktopPushDevice(id: string, userId: string, session: string) {
  const now = Date.now();
  let device = await getDesktopPushDevice(id, userId);
  if (!device) {
    await pushCommand({
      delete: DESKTOP_PUSH_DEVICES,
      deletes: [{ q: { userId, updatedAt: { $lt: now - 90 * DAY } }, limit: 0 }],
    });
    try {
      await pushCommand({
        update: DESKTOP_PUSH_DEVICES,
        updates: [{
          q: { _id: id, userId },
          u: {
            $setOnInsert: {
              enabled: true,
              categories: PUSH_CATEGORIES.map((c) => c.key),
              queue: [],
              session,
              updatedAt: now,
            },
          },
          upsert: true,
        }],
      });
    } catch (error) {
      if (!(await getDesktopPushDevice(id, userId))) throw error;
    }
    device = await getDesktopPushDevice(id, userId);
  }
  if (!device) throw new Error("Impossible d'enregistrer cet ordinateur.");

  if (device.session !== session) {
    // A new login must not receive notifications queued for a previous session.
    await pushCommand({
      update: DESKTOP_PUSH_DEVICES,
      updates: [{
        q: { _id: id, userId, session: device.session },
        u: { $set: { session, queue: [], updatedAt: now } },
      }],
    });
    device = await getDesktopPushDevice(id, userId);
  } else if (now - Number(device.updatedAt) > 60 * 60 * 1000) {
    await pushCommand({
      update: DESKTOP_PUSH_DEVICES,
      updates: [{ q: { _id: id, userId }, u: { $set: { updatedAt: now } } }],
    });
  }
  if (!device) throw new Error("Impossible d'enregistrer cet ordinateur.");
  return device;
}

export async function queueDesktopNotifications(notifications: PushInput[], onlyDevice?: string) {
  if (!notifications.length) return 0;
  const userIds = [...new Set(notifications.map((n) => n.userId))];
  const now = Date.now();
  const devices: DesktopPushDevice[] = await findPushDocuments(DESKTOP_PUSH_DEVICES, {
    userId: { $in: userIds },
    enabled: true,
    session: { $ne: "" },
    updatedAt: { $gte: now - INACTIVE },
    ...(onlyDevice ? { _id: onlyDevice } : {}),
  });
  if (!devices.length) return 0;

  const active = await prisma.user.findMany({
    where: { id: { in: [...new Set(devices.map((d) => d.userId))] }, isActive: true },
    select: { id: true },
  });
  const activeIds = new Set(active.map((u) => u.id));
  const updates: Record<string, unknown>[] = [];
  const recipients = new Set<string>();

  for (const device of devices) {
    if (!activeIds.has(device.userId)) continue;
    const items: DesktopNotification[] = notifications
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
    recipients.add(device.userId);
    updates.push({
      q: { _id: device._id, userId: device.userId, enabled: true, session: device.session },
      u: { $push: { queue: { $each: items.slice(-100), $slice: -100 } } },
    });
  }
  for (let i = 0; i < updates.length; i += 100) {
    await pushCommand({ update: DESKTOP_PUSH_DEVICES, updates: updates.slice(i, i + 100) });
  }
  for (const userId of recipients) signalDesktopNotifications(userId);
  return updates.length;
}

export async function deliverDesktopNotifications(notifications: PushInput[]) {
  try {
    await queueDesktopNotifications(notifications);
  } catch (error) {
    console.warn("Échec des notifications de l'application Windows :", error instanceof Error ? error.message : error);
  }
}

export async function desktopPushUsers(): Promise<string[]> {
  const devices: DesktopPushDevice[] = await findPushDocuments(DESKTOP_PUSH_DEVICES, {
    enabled: true,
    session: { $ne: "" },
    updatedAt: { $gte: Date.now() - INACTIVE },
  });
  return [...new Set(devices.map((d) => d.userId))];
}

export function pendingDesktopNotifications(device: DesktopPushDevice | undefined): DesktopNotification[] {
  if (!device?.enabled) return [];
  const cutoff = Date.now() - DAY;
  return (device.queue || [])
    .filter((n) => Number(n.createdAt) >= cutoff)
    .filter((n) => n.type === "__TEST__" || device.categories?.includes(pushCategory(n.type)))
    .slice(0, 20);
}

export async function acknowledgeDesktopNotifications(id: string, userId: string, session: string, ack: string[]) {
  await pushCommand({
    update: DESKTOP_PUSH_DEVICES,
    updates: [{
      q: { _id: id, userId, session },
      u: {
        $pull: {
          queue: {
            $or: [
              { id: { $in: ack } },
              { createdAt: { $lt: Date.now() - DAY } },
            ],
          },
        },
      },
    }],
  });
}

export function waitForDesktopNotification(userId: string, ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    let set = listeners.get(userId);
    if (!set) {
      set = new Set();
      listeners.set(userId, set);
    }
    const current = set;
    const done = () => {
      clearTimeout(timer);
      current.delete(done);
      if (!current.size && listeners.get(userId) === current) listeners.delete(userId);
      signal.removeEventListener("abort", done);
      resolve();
    };
    const timer = setTimeout(done, ms);
    current.add(done);
    signal.addEventListener("abort", done, { once: true });
    if (signal.aborted) done();
  });
}
