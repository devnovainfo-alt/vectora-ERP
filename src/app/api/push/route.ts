import { getCurrentUser } from "@/lib/auth";
import {
  getPushStatusAction,
  sendTestPushAction,
  subscribePushAction,
  unsubscribePushAction,
  updatePushPreferencesAction,
} from "@/lib/webPushHandlers";

export const dynamic = "force-dynamic";

function json(data: unknown, status = 200) {
  return Response.json(data, { status, headers: { "Cache-Control": "no-store" } });
}

export async function POST(request: Request) {
  const user = await getCurrentUser();
  if (!user) return json({ success: false, error: "UNAUTHORIZED" }, 401);

  const origin = request.headers.get("origin");
  const host = request.headers.get("x-forwarded-host") || request.headers.get("host");
  if (origin) {
    try {
      if (new URL(origin).host !== host) return json({ success: false, error: "Origine non autorisée." }, 403);
    } catch {
      return json({ success: false, error: "Origine non autorisée." }, 403);
    }
  }
  if (!request.headers.get("content-type")?.toLowerCase().startsWith("application/json")) {
    return json({ success: false, error: "Requête invalide." }, 415);
  }

  let body: any;
  try {
    const text = await request.text();
    if (text.length > 8192) return json({ success: false, error: "Requête trop volumineuse." }, 413);
    body = JSON.parse(text);
  } catch {
    return json({ success: false, error: "Requête invalide." }, 400);
  }
  if (!body || typeof body !== "object") return json({ success: false, error: "Requête invalide." }, 400);

  switch (body.action) {
    case "status":
      return json(await getPushStatusAction(body.endpoint));
    case "subscribe":
      return json(await subscribePushAction(body.subscription));
    case "unsubscribe":
      return json(await unsubscribePushAction(body.endpoint));
    case "preferences":
      return json(await updatePushPreferencesAction(body.endpoint, body.categories));
    case "test":
      return json(await sendTestPushAction(body.endpoint));
    default:
      return json({ success: false, error: "Requête invalide." }, 400);
  }
}
