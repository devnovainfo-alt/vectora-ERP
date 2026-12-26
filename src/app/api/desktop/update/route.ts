import { createHash } from "crypto";
import { readFile } from "fs/promises";
import path from "path";
import { desktopJson, getDesktopUser } from "@/lib/desktopCalendar";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET() {
  try {
    const user = await getDesktopUser();
    if (!user) {
      return desktopJson({ error: "Veuillez vous connecter pour rechercher des mises à jour." }, 401);
    }
    const executable = await readFile(path.join(process.cwd(), "desktop", "erp", "VectoraERP.exe"));
    return desktopJson({
      version: "1.0.0",
      sha256: createHash("sha256").update(executable).digest("hex"),
      size: executable.length,
    });
  } catch (error) {
    console.error("Desktop update check error:", error);
    return desktopJson({ error: "Recherche de mises à jour momentanément indisponible." }, 503);
  }
}
