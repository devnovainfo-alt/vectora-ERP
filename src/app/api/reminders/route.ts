import { getCurrentUser } from "@/lib/auth";
import {
  findCalendarReminders,
  processCalendarReminders,
} from "@/lib/calendarReminders";
import { findPushDocuments, getPushSubscriptions, pushEndpointId } from "@/lib/webPush";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

function json(data: unknown, status = 200) {
  return Response.json(data, { status, headers: { "Cache-Control": "no-store" } });
}

export async function POST(request: Request) {
  const user = await getCurrentUser();
  if (!user) return json({ error: "UNAUTHORIZED" }, 401);

  const origin = request.headers.get("origin");
  const host = request.headers.get("x-forwarded-host") || request.headers.get("host");
  if (origin) {
    try {
      if (new URL(origin).host !== host) return json({ error: "Origine non autorisée." }, 403);
    } catch {
      return json({ error: "Origine non autorisée." }, 403);
    }
  }
  if (!request.headers.get("content-type")?.toLowerCase().startsWith("application/json")) {
    return json({ error: "Requête invalide." }, 415);
  }

  try {
    const body = await request.json().catch(() => null);
    if (!body || typeof body !== "object") return json({ error: "Requête invalide." }, 400);

    const enabled = body.enabled === true;
    await processCalendarReminders(enabled ? user.id : undefined);
    if (!enabled) return json({ upcoming: [], delivered: [], pushCategories: null, now: Date.now() });

    const endpoint = typeof body.endpoint === "string" && body.endpoint.length <= 2048 ? body.endpoint : null;
    const [upcoming, subscriptions] = await Promise.all([
      findCalendarReminders([user.id], new Date(), 24 * 60 * 60 * 1000),
      endpoint
        ? getPushSubscriptions({ _id: pushEndpointId(endpoint), userId: user.id })
        : Promise.resolve([]),
    ]);
    const due = upcoming.filter((r) => new Date(r.startTime).getTime() - Date.now() <= 30 * 60 * 1000);
    const rows = due.length
      ? await findPushDocuments("CalendarReminderDeliveries", { _id: { $in: due.map((r) => r.id) }, userId: user.id })
      : [];
    const deliveredIds = new Set(rows.map((r) => r._id));
    const delivered = due.filter((r) => deliveredIds.has(r.id));

    return json({
      upcoming: upcoming.map((r) => ({ id: r.id, startTime: r.startTime })),
      delivered,
      pushCategories: subscriptions[0]?.categories ?? null,
      now: Date.now(),
    });
  } catch (error) {
    console.warn("Erreur des rappels du calendrier :", error instanceof Error ? error.message : error);
    return json({ error: "Impossible de charger les rappels." }, 500);
  }
}
