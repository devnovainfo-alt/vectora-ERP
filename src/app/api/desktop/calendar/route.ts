import { algiersDate, calendarRange, desktopJson, getDesktopUser, loadDesktopCalendar } from "@/lib/desktopCalendar";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(req: Request) {
  try {
    const user = await getDesktopUser();
    if (!user) {
      return desktopJson({ error: "Votre session a expiré. Veuillez vous reconnecter." }, 401);
    }
    const params = new URL(req.url).searchParams;
    const month = params.get("month") || algiersDate(new Date()).slice(0, 7);
    const scope = params.get("scope") || "mine";
    if (!calendarRange(month) || (scope !== "mine" && scope !== "all")) {
      return desktopJson({ error: "Paramètres de calendrier invalides." }, 400);
    }
    return desktopJson(await loadDesktopCalendar(user, month, scope));
  } catch (error) {
    console.error("Desktop calendar synchronization error:", error);
    return desktopJson({ error: "Synchronisation momentanément indisponible." }, 503);
  }
}
