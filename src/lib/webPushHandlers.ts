import { cookies } from "next/headers";
import { z } from "zod";
import { requireAuth } from "@/lib/auth";
import { PUSH_CATEGORIES, type PushCategory } from "@/lib/pushCategories";
import {
  getPushSubscriptions,
  getVapidKeys,
  isAllowedPushEndpoint,
  pushEndpointId,
  removePushSubscription,
  savePushSubscription,
  sendPushToSubscription,
  updatePushCategories,
} from "@/lib/webPush";

const COOKIE = "vectora_push_device";
const allCategories = PUSH_CATEGORIES.map((c) => c.key) as PushCategory[];
const categorySchema = z.array(z.enum(["tasks", "appointments", "chat", "other"])).max(4);
const subscriptionSchema = z.object({
  endpoint: z.string().url().max(2048).refine(isAllowedPushEndpoint, "Service de notification non pris en charge."),
  keys: z.object({
    p256dh: z.string().regex(/^[A-Za-z0-9_-]{80,100}$/),
    auth: z.string().regex(/^[A-Za-z0-9_-]{16,32}$/),
  }),
});

function message(error: unknown) {
  if (error instanceof z.ZodError) return "Abonnement aux notifications invalide.";
  return error instanceof Error && !error.name.startsWith("Prisma")
    ? error.message
    : "Impossible de configurer les notifications push.";
}

export async function getPushStatusAction(endpoint?: string | null) {
  try {
    const user = await requireAuth();
    const vapid = await getVapidKeys();
    const subscription =
      typeof endpoint === "string" && endpoint.length <= 2048
        ? (await getPushSubscriptions({ _id: pushEndpointId(endpoint), userId: user.id }))[0]
        : undefined;
    return {
      success: true as const,
      publicKey: vapid.publicKey,
      enabled: Boolean(subscription),
      categories: subscription?.categories || allCategories,
    };
  } catch (error) {
    return { success: false as const, error: message(error) };
  }
}

export async function subscribePushAction(input: {
  endpoint: string;
  keys: { p256dh: string; auth: string };
}) {
  try {
    const user = await requireAuth();
    const parsed = subscriptionSchema.parse(input);
    const id = pushEndpointId(parsed.endpoint);
    await savePushSubscription({
      _id: id,
      userId: user.id,
      endpoint: parsed.endpoint,
      keys: parsed.keys,
      categories: allCategories,
      createdAt: new Date().toISOString(),
    });
    const cookieStore = await cookies();
    cookieStore.set(COOKIE, id, {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      path: "/",
      maxAge: 60 * 60 * 24 * 365,
    });
    return { success: true as const };
  } catch (error) {
    return { success: false as const, error: message(error) };
  }
}

export async function unsubscribePushAction(endpoint: string) {
  try {
    const user = await requireAuth();
    if (typeof endpoint !== "string" || endpoint.length > 2048) throw new Error("Appareil invalide.");
    await removePushSubscription(pushEndpointId(endpoint), user.id);
    (await cookies()).delete(COOKIE);
    return { success: true as const };
  } catch (error) {
    return { success: false as const, error: message(error) };
  }
}

export async function updatePushPreferencesAction(endpoint: string, categories: PushCategory[]) {
  try {
    const user = await requireAuth();
    if (typeof endpoint !== "string" || endpoint.length > 2048) throw new Error("Appareil invalide.");
    const parsed = categorySchema.parse(categories);
    await updatePushCategories(pushEndpointId(endpoint), user.id, parsed);
    return { success: true as const };
  } catch (error) {
    return { success: false as const, error: message(error) };
  }
}

export async function sendTestPushAction(endpoint: string) {
  try {
    const user = await requireAuth();
    if (typeof endpoint !== "string" || endpoint.length > 2048) throw new Error("Appareil invalide.");
    const subscription = (await getPushSubscriptions({ _id: pushEndpointId(endpoint), userId: user.id }))[0];
    if (!subscription) throw new Error("Activez les notifications push sur cet appareil.");
    const sent = await sendPushToSubscription(subscription, {
      userId: user.id,
      title: "VECTORA DIGITAL",
      message: "Les notifications push sont activées sur cet appareil.",
      type: "SYSTEM",
      link: "/dashboard",
    });
    if (!sent) throw new Error("La notification de test n'a pas pu être envoyée. Désactivez puis réactivez les notifications.");
    return { success: true as const };
  } catch (error) {
    return { success: false as const, error: message(error) };
  }
}
