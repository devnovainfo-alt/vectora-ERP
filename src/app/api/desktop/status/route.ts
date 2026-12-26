import { createHash } from "crypto";
import { prisma } from "@/lib/prisma";
import { desktopJson, getDesktopUser } from "@/lib/desktopCalendar";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET() {
  try {
    const user = await getDesktopUser();
    if (!user) return desktopJson({ authenticated: false });

    const permissions = await prisma.directionAccessConfig.findUnique({
      where: { profileId: user.id },
      select: { pageKeys: true, quickActionKeys: true, canAttend: true, attendeeIds: true },
    });
    const access = createHash("sha256")
      .update(JSON.stringify({ userId: user.id, role: user.role, permissions }))
      .digest("hex");
    return desktopJson({ authenticated: true, access });
  } catch (error) {
    console.error("Desktop status error:", error);
    return desktopJson({ error: "Vérification de la connexion momentanément indisponible." }, 503);
  }
}
