import { prisma } from "@/lib/prisma";
import { desktopJson, getDesktopUser } from "@/lib/desktopCalendar";
import { canChangeTodayTask, loadTodayTasks, todayTaskWhere } from "@/lib/desktopTodayTasks";
import { updateTaskStatusAction } from "@/actions/production";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(req: Request) {
  try {
    const user = await getDesktopUser();
    if (!user) {
      return desktopJson({ error: "Votre session a expiré. Veuillez vous reconnecter." }, 401);
    }
    const scope = new URL(req.url).searchParams.get("scope") || "mine";
    if (scope !== "mine" && scope !== "all") {
      return desktopJson({ error: "Paramètres invalides." }, 400);
    }
    return desktopJson(await loadTodayTasks(user, scope));
  } catch (error) {
    console.error("Desktop today tasks synchronization error:", error);
    return desktopJson({ error: "Synchronisation momentanément indisponible." }, 503);
  }
}

export async function POST(req: Request) {
  try {
    const user = await getDesktopUser();
    if (!user) {
      return desktopJson({ error: "Votre session a expiré. Veuillez vous reconnecter." }, 401);
    }
    const contentType = (req.headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
    if (contentType !== "application/json") {
      return desktopJson({ error: "Requête invalide." }, 415);
    }
    const origin = req.headers.get("origin");
    if (origin) {
      const url = new URL(req.url);
      const host = (req.headers.get("x-forwarded-host") || req.headers.get("host") || url.host).split(",")[0].trim();
      try {
        if (new URL(origin).host !== host) {
          return desktopJson({ error: "Requête non autorisée." }, 403);
        }
      } catch {
        return desktopJson({ error: "Requête non autorisée." }, 403);
      }
    }

    let body;
    try {
      body = await req.json();
    } catch {
      return desktopJson({ error: "Requête invalide." }, 400);
    }
    if (
      !body ||
      typeof body.id !== "string" ||
      !body.id ||
      typeof body.done !== "boolean" ||
      (body.scope !== "mine" && body.scope !== "all")
    ) {
      return desktopJson({ error: "Paramètres invalides." }, 400);
    }

    if (body.userId !== undefined && body.userId !== user.id) {
      return desktopJson({ error: "Le compte connecté a changé. Veuillez actualiser le widget." }, 409);
    }

    const { allowed, where } = await todayTaskWhere(user, body.scope, true);
    const task = allowed
      ? await prisma.projectTask.findFirst({
          where: { AND: [where, { id: body.id }] },
          select: { id: true, status: true, assigneeId: true, additionalAssigneeIds: true },
        })
      : null;
    if (!task || !canChangeTodayTask(user, task)) {
      return desktopJson({ error: "Vous ne pouvez pas modifier cette tâche." }, 403);
    }

    const done = task.status === "COMPLETED";
    if (done !== body.done) {
      await updateTaskStatusAction(task.id, body.done ? "COMPLETED" : "TODO");
    }
    return desktopJson({ success: true });
  } catch (error) {
    console.error("Desktop today task update error:", error);
    return desktopJson({ error: "Impossible de modifier la tâche pour le moment." }, 503);
  }
}
