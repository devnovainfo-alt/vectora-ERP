import { createHash } from "crypto";
import { prisma } from "@/lib/prisma";
import { getSession } from "@/lib/auth";
import { algiersDate, calendarRange, desktopJson, getDesktopUser, loadDesktopCalendar } from "@/lib/desktopCalendar";
import { loadTodayTasks } from "@/lib/desktopTodayTasks";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(req: Request) {
  try {
    const user = await getDesktopUser();
    const session = await getSession();
    if (!user || !session || session.userId !== user.id) {
      return desktopJson({ error: "Votre session a expiré. Veuillez vous reconnecter." }, 401);
    }
    const params = new URL(req.url).searchParams;
    const month = params.get("month") || algiersDate(new Date()).slice(0, 7);
    const scope = params.get("scope") || "mine";
    const taskScope = params.get("taskScope") || scope;
    if (
      !calendarRange(month) ||
      (scope !== "mine" && scope !== "all") ||
      (taskScope !== "mine" && taskScope !== "all")
    ) {
      return desktopJson({ error: "Paramètres de calendrier invalides." }, 400);
    }

    const permissions = await prisma.directionAccessConfig.findUnique({
      where: { profileId: user.id },
      select: { pageKeys: true, quickActionKeys: true, canAttend: true, attendeeIds: true },
    });
    const access = createHash("sha256")
      .update(JSON.stringify({ userId: user.id, role: user.role, permissions }))
      .digest("hex");
    const [calendar, tasks] = await Promise.all([
      loadDesktopCalendar(user, month, scope),
      loadTodayTasks(user, taskScope),
    ]);
    return desktopJson({
      user: { id: user.id, name: user.name },
      access,
      expiresAt: (session.exp || 0) * 1000,
      today: algiersDate(new Date()),
      syncedAt: new Date().toISOString(),
      calendar,
      tasks,
    });
  } catch (error) {
    console.error("Mobile widget synchronization error:", error);
    return desktopJson({ error: "Synchronisation momentanément indisponible." }, 503);
  }
}
