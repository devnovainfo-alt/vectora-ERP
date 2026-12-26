import { createRemoteJWKSet, jwtVerify } from "jose";
import { processCalendarReminders } from "@/lib/calendarReminders";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const issuer = "https://token.actions.githubusercontent.com";
const jwks = createRemoteJWKSet(new URL(`${issuer}/.well-known/jwks`));
const repository = "devnovainfo-alt/vectora-ERP";

async function authorized(request: Request) {
  const token = request.headers.get("authorization")?.replace(/^Bearer /, "");
  if (!token) return false;
  if (process.env.CRON_SECRET && token === process.env.CRON_SECRET) return true;
  try {
    const { payload } = await jwtVerify(token, jwks, {
      issuer,
      audience: "vectora-calendar-reminders",
      algorithms: ["RS256"],
    });
    return (
      payload.repository === repository &&
      payload.ref === "refs/heads/main" &&
      payload.workflow_ref === `${repository}/.github/workflows/calendar-reminders.yml@refs/heads/main` &&
      (payload.event_name === "schedule" || payload.event_name === "workflow_dispatch" || payload.event_name === "push")
    );
  } catch {
    return false;
  }
}

export async function POST(request: Request) {
  if (!(await authorized(request))) {
    return Response.json({ error: "Non autorisé." }, { status: 401 });
  }
  try {
    await processCalendarReminders();
    return Response.json({ success: true }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.warn("Erreur des rappels automatiques :", error instanceof Error ? error.message : error);
    return Response.json({ success: false }, { status: 500 });
  }
}
