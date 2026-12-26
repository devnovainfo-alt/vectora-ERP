import { z } from "zod";
import { desktopJson, getDesktopUser } from "@/lib/desktopCalendar";
import { pushCommand } from "@/lib/webPush";
import { processCalendarReminders } from "@/lib/calendarReminders";
import {
  DESKTOP_PUSH_DEVICES,
  acknowledgeDesktopNotifications,
  desktopDeviceId,
  desktopSessionHash,
  getDesktopPushDevice,
  pendingDesktopNotifications,
  queueDesktopNotifications,
  registerDesktopPushDevice,
  signalDesktopNotifications,
  validDesktopDevice,
  waitForDesktopNotification,
  type DesktopPushDevice,
} from "@/lib/desktopPush";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 60;

const schema = z.object({
  action: z.enum(["poll", "status", "enable", "disable", "preferences", "test", "logout"]),
  device: z.string().refine(validDesktopDevice),
  ack: z.array(z.string().max(100)).max(100).optional(),
  categories: z.array(z.enum(["tasks", "appointments", "chat", "other"])).max(4).optional(),
  reminders: z.boolean().optional(),
  wait: z.boolean().optional(),
});

function status(device: DesktopPushDevice) {
  return { userId: device.userId, enabled: device.enabled, categories: device.categories };
}

export async function POST(req: Request) {
  try {
    const user = await getDesktopUser();
    if (!user) return desktopJson({ error: "Votre session a expiré. Veuillez vous reconnecter." }, 401);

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
    const id = desktopDeviceId(user.id, body.device);
    const session = desktopSessionHash(req);

    if (body.action === "logout") {
      await pushCommand({
        update: DESKTOP_PUSH_DEVICES,
        updates: [{ q: { _id: id, userId: user.id, session }, u: { $set: { session: "", queue: [] } } }],
      });
      signalDesktopNotifications(user.id);
      return desktopJson({ success: true });
    }

    let device = await registerDesktopPushDevice(id, user.id, session);
    if (device.session !== session) return desktopJson({ error: "Votre session a changé." }, 409);

    if (body.action === "enable" || body.action === "disable" || body.action === "preferences") {
      let change: Record<string, unknown>;
      if (body.action === "preferences") {
        if (!body.categories) return desktopJson({ error: "Catégories de notification invalides." }, 400);
        change = { categories: [...new Set(body.categories)] };
      } else {
        change = { enabled: body.action === "enable", queue: [] };
      }
      await pushCommand({
        update: DESKTOP_PUSH_DEVICES,
        updates: [{
          q: { _id: id, userId: user.id, session },
          u: { $set: { ...change, updatedAt: Date.now() } },
        }],
      });
      signalDesktopNotifications(user.id);
      device = (await getDesktopPushDevice(id, user.id))!;
      return desktopJson(status(device));
    }

    if (body.action === "status") return desktopJson(status(device));

    if (body.action === "test") {
      if (!device.enabled) return desktopJson({ error: "Activez les notifications sur cet ordinateur." }, 400);
      const sent = await queueDesktopNotifications([{
        userId: user.id,
        title: "VECTORA DIGITAL",
        message: "Les notifications sont activées dans l'application Windows.",
        type: "__TEST__",
        link: "/dashboard",
      }], id);
      if (!sent) return desktopJson({ error: "La notification de test n'a pas pu être envoyée." }, 503);
      return desktopJson({ success: true });
    }

    if (body.ack?.length) {
      await acknowledgeDesktopNotifications(id, user.id, session, body.ack);
    }

    if (body.reminders && device.enabled) {
      try {
        await processCalendarReminders(user.id);
      } catch (error) {
        console.warn("Erreur des rappels Windows :", error instanceof Error ? error.message : error);
      }
    }

    const deadline = Date.now() + (body.wait ? 15000 : 0);
    while (true) {
      const current = await getDesktopPushDevice(id, user.id);
      if (!current || current.session !== session) {
        return desktopJson({ error: "Votre session a changé." }, 409);
      }
      const notifications = pendingDesktopNotifications(current);
      const changed = current.enabled !== device.enabled ||
        JSON.stringify(current.categories) !== JSON.stringify(device.categories);
      if (notifications.length || changed || !current.enabled || !body.wait ||
          Date.now() >= deadline || req.signal.aborted) {
        const active = await getDesktopUser();
        if (!active || active.id !== user.id) {
          return desktopJson({ error: "Votre session a expiré. Veuillez vous reconnecter." }, 401);
        }
        return desktopJson({ ...status(current), notifications });
      }
      await waitForDesktopNotification(user.id, Math.min(2000, Math.max(1, deadline - Date.now())), req.signal);
    }
  } catch (error) {
    console.error("Desktop notifications error:", error);
    return desktopJson({ error: "Notifications momentanément indisponibles." }, 503);
  }
}
