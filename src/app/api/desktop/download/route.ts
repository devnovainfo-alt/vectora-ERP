import { readFile } from "fs/promises";
import path from "path";
import { desktopHeaders, desktopJson, getDesktopUser } from "@/lib/desktopCalendar";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

function serverOrigin(req: Request): string | null {
  const url = new URL(req.url);
  const host = (req.headers.get("x-forwarded-host") || req.headers.get("host") || url.host)
    .split(",")[0]
    .trim();
  const protocol = (req.headers.get("x-forwarded-proto") || url.protocol.replace(":", ""))
    .split(",")[0]
    .trim();
  try {
    const origin = new URL(`${protocol}://${host}`);
    const local = ["localhost", "127.0.0.1", "[::1]"].includes(origin.hostname);
    if (
      origin.host !== host.toLowerCase() &&
      !(origin.port === "" && host.toLowerCase() === `${origin.hostname}:${protocol === "https" ? "443" : "80"}`)
    ) {
      return null;
    }
    if (origin.username || origin.password || origin.pathname !== "/") return null;
    if (origin.protocol !== "https:" && !(origin.protocol === "http:" && local)) return null;
    return origin.origin;
  } catch {
    return null;
  }
}

export async function GET(req: Request) {
  try {
    const user = await getDesktopUser();
    if (!user) {
      return desktopJson({ error: "Veuillez vous connecter pour télécharger le widget." }, 401);
    }
    const server = serverOrigin(req);
    if (!server) {
      return desktopJson({ error: "Téléchargez le widget depuis l'adresse HTTPS de votre ERP." }, 400);
    }

    const app = new URL(req.url).searchParams.get("app");
    if (app !== null && app !== "erp" && app !== "widget" && app !== "tasks") {
      return desktopJson({ error: "Application Windows inconnue." }, 400);
    }
    const fullApp = app === "erp";
    const executable = await readFile(
      fullApp
        ? path.join(process.cwd(), "desktop", "erp", "VectoraERP.exe")
        : app === "tasks"
          ? path.join(process.cwd(), "desktop", "tasks", "VectoraTasks.exe")
          : path.join(process.cwd(), "desktop", "windows", "VectoraAgenda.exe")
    );
    // The installer reads this configuration appended to the Windows executable.
    // No user credentials or session information are included in the download.
    const config = Buffer.from(JSON.stringify({ server }), "utf8");
    const footer = Buffer.alloc(12);
    footer.writeInt32LE(config.length, 0);
    footer.write("VECTCFG1", 4, "ascii");
    const download = Buffer.concat([executable, config, footer]);

    return new Response(new Uint8Array(download), {
      headers: {
        ...desktopHeaders,
        "Content-Type": "application/vnd.microsoft.portable-executable",
        "Content-Disposition": fullApp
          ? 'attachment; filename="Installer-Vectora-ERP.exe"'
          : app === "tasks"
            ? 'attachment; filename="Installer-Vectora-Taches.exe"'
            : 'attachment; filename="Installer-Vectora-Agenda.exe"',
        "Content-Length": String(download.length),
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (error) {
    console.error("Desktop widget download error:", error);
    return desktopJson({ error: "Téléchargement momentanément indisponible. Réessayez." }, 503);
  }
}
