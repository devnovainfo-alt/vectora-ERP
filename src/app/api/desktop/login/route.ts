import { POST as login } from "@/app/api/auth/login/route";
import { desktopJson } from "@/lib/desktopCalendar";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

// Use the ERP login handler directly, including on deployments with the custom server.
export async function POST(req: Request) {
  try {
    const body = await req.json();
    if (
      !body ||
      typeof body.email !== "string" ||
      typeof body.password !== "string" ||
      !body.email.trim() ||
      !body.password
    ) {
      return desktopJson({ error: "Veuillez renseigner votre email et mot de passe." }, 400);
    }
    const response = await login(
      new Request(req.url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: body.email,
          password: body.password,
          rememberMe: body.rememberMe === true,
        }),
      })
    );
    if (response.status >= 500) {
      return desktopJson({ error: "Connexion momentanément indisponible. Réessayez." }, 503);
    }
    response.headers.set("Cache-Control", "private, no-store");
    return response;
  } catch {
    return desktopJson({ error: "Requête de connexion invalide." }, 400);
  }
}
