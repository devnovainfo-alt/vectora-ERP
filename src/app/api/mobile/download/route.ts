import { readFile } from "node:fs/promises";
import path from "node:path";
import { desktopHeaders, desktopJson, getDesktopUser } from "@/lib/desktopCalendar";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET() {
  try {
    const user = await getDesktopUser();
    if (!user) {
      return desktopJson({ error: "Veuillez vous connecter pour télécharger l'application Android." }, 401);
    }
    const apk = await readFile(path.join(process.cwd(), "mobile", "releases", "Vectora-ERP.apk"));
    return new Response(new Uint8Array(apk), {
      headers: {
        ...desktopHeaders,
        "Content-Type": "application/vnd.android.package-archive",
        "Content-Disposition": 'attachment; filename="Vectora-ERP.apk"',
        "Content-Length": String(apk.length),
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (error) {
    console.error("Android download error:", error);
    return desktopJson({ error: "Téléchargement Android momentanément indisponible." }, 503);
  }
}
