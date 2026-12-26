import { cookies } from "next/headers";
import { z } from "zod";
import { getSession } from "@/lib/auth";
import { desktopJson, getDesktopUser } from "@/lib/desktopCalendar";
import { pushCommand } from "@/lib/webPush";
import { PUSH_CATEGORIES } from "@/lib/pushCategories";
import { processCalendarReminders } from "@/lib/calendarReminders";
import {
  ANDROID_PUSH_DEVICES,
  androidDeviceId,
  androidDeviceMatches,
  androidFirebaseClient,
  androidSessionHash,
  getAndroidPushDevice,
  pendingAndroidNotifications,
  queueAndroidNotifications,
  type AndroidPushDevice,
} from "@/lib/androidPush";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 60;

const schema = z.object({
  action: z.enum(["status", "enable", "disable", "preferences", "test", "poll"]),
  device: z.string().regex(/^[a-f0-9]{32}$/),
  ack: z.array(z.string().max(100)).max(100).optional(),
  categories: z.array(z.enum(["tasks", "appointments", "chat", "other"])).max(4).optional(),
  fcmToken: z.string().max(4096).optional(),
  reminders: z.boolean().optional(),
});

function status(userId: string, session: string, device?: AndroidPushDevice) {
  const firebase = androidFirebaseClient();
  const current = androidDeviceMatches(device, userId, session) ? device : undefined;
  return {
    userId,
    session,
    enabled: Boolean(current?.enabled),
    categories: current?.categories || PUSH_CATEGORIES.map((c) => c.key),
    firebase,
    delivery: firebase && current?.fcmToken ? "firebase" : "periodic",
  };
}

export async function POST(req: Request) {
  try {
    const user = await getDesktopUser();
    const auth = await getSession();
    const token = (await cookies()).get("boostera_session")?.value;
    if (!user || !auth || auth.userId !== user.id || !token) {
      return desktopJson({ error: "Votre session a expiré. Veuillez vous reconnecter." }, 401);
    }

    const contentType = (req.headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
    if (contentType !== "application/json") return desktopJson({ error: "Requête invalide." }, 415);
    const origin = req.headers.get("origin");
    if (origin) {
      const host = (req.headers.get("x-forwarded-host") || req.headers.get("host") || new URL(req.url).host)
        .split(",")[0].trim();
      try {
        if (new URL(origin).host !== host) return desktopJson({ error: "Requête non autorisée." }, 403);
      } catch {
        return desktopJson({ error: "Requête non autorisée." }, 403);
      }
    }

    const parsed = schema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return desktopJson({ error: "Paramètres de notification invalides." }, 400);
    const body = parsed.data;
    const id = androidDeviceId(body.device);
    const session = androidSessionHash(token);
    const owner = { _id: id, userId: user.id, session };
    let device = await getAndroidPushDevice(id);
    const matches = androidDeviceMatches(device, user.id, session);

    const updateToken = async (fcmToken: string) => {
      if (fcmToken) {
        await pushCommand({
          update: ANDROID_PUSH_DEVICES,
          updates: [{
            q: { _id: { $ne: id }, fcmToken },
            u: { $set: { fcmToken: "" } },
            multi: true,
          }],
        });
      }
      await pushCommand({
        update: ANDROID_PUSH_DEVICES,
        updates: [{ q: { ...owner, enabled: true }, u: { $set: { fcmToken } } }],
      });
    };

    if (body.action === "enable") {
      const now = Date.now();
      await pushCommand({
        delete: ANDROID_PUSH_DEVICES,
        deletes: [{ q: { expiresAt: { $lt: now } }, limit: 0 }],
      });
      if (matches && device?.enabled) {
        if (body.fcmToken !== undefined && body.fcmToken !== device.fcmToken) await updateToken(body.fcmToken);
      } else {
        const replacement: AndroidPushDevice = {
          _id: id,
          userId: user.id,
          session,
          expiresAt: (auth.exp || 0) * 1000,
          enabled: true,
          categories: PUSH_CATEGORIES.map((c) => c.key),
          fcmToken: "",
          queue: [],
          updatedAt: now,
        };
        await pushCommand({
          update: ANDROID_PUSH_DEVICES,
          updates: [{ q: { _id: id }, u: replacement, upsert: true }],
        });
        if (body.fcmToken) await updateToken(body.fcmToken);
      }
      return desktopJson(status(user.id, session, await getAndroidPushDevice(id)));
    }

    if (body.action === "disable") {
      await pushCommand({
        delete: ANDROID_PUSH_DEVICES,
        deletes: [{ q: owner, limit: 1 }],
      });
      return desktopJson(status(user.id, session));
    }

    if (body.action === "status") return desktopJson(status(user.id, session, device));

    if (!matches || !device) {
      if (body.action === "poll") {
        return desktopJson({ ...status(user.id, session), notifications: [] });
      }
      return desktopJson({ error: "Activez les notifications sur ce téléphone." }, 400);
    }

    if (body.action === "preferences") {
      if (!body.categories) return desktopJson({ error: "Catégories de notification invalides." }, 400);
      const categories = [...new Set(body.categories)];
      await pushCommand({
        update: ANDROID_PUSH_DEVICES,
        updates: [{ q: owner, u: { $set: { categories, updatedAt: Date.now() } } }],
      });
      return desktopJson(status(user.id, session, await getAndroidPushDevice(id)));
    }

    if (body.action === "test") {
      if (!device.enabled) return desktopJson({ error: "Activez les notifications sur ce téléphone." }, 400);
      const sent = await queueAndroidNotifications([{
        userId: user.id,
        title: "VECTORA DIGITAL",
        message: "Les notifications sont activées dans l'application Android.",
        type: "__TEST__",
        link: "/dashboard",
      }], id);
      if (!sent.queued) return desktopJson({ error: "La notification de test n'a pas pu être envoyée." }, 503);
      return desktopJson({ success: true, pushed: sent.pushed > 0 });
    }

    if (body.ack?.length) {
      await pushCommand({
        update: ANDROID_PUSH_DEVICES,
        updates: [{
          q: owner,
          u: {
            $pull: {
              queue: {
                $or: [
                  { id: { $in: body.ack } },
                  { createdAt: { $lt: Date.now() - 24 * 60 * 60 * 1000 } },
                ],
              },
            },
          },
        }],
      });
    }

    if (device.enabled && body.fcmToken !== undefined && body.fcmToken !== device.fcmToken) {
      await updateToken(body.fcmToken);
    }

    if (body.reminders && device.enabled) {
      try {
        await processCalendarReminders(user.id);
      } catch (error) {
        console.warn("Erreur des rappels Android :", error instanceof Error ? error.message : error);
      }
    }

    device = await getAndroidPushDevice(id);
    const active = await getDesktopUser();
    if (!active || active.id !== user.id) {
      return desktopJson({ error: "Votre session a expiré. Veuillez vous reconnecter." }, 401);
    }
    return desktopJson({
      ...status(user.id, session, device),
      notifications: androidDeviceMatches(device, user.id, session) ? pendingAndroidNotifications(device) : [],
    });
  } catch (error) {
    console.error("Android notifications error:", error);
    return desktopJson({ error: "Notifications momentanément indisponibles." }, 503);
  }
}
