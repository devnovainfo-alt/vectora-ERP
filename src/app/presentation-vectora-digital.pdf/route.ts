import { loadPresentationFile } from "@/lib/agency-outreach";

export const dynamic = "force-dynamic";

export async function GET() {
  const file = await loadPresentationFile();
  if (!file) {
    return new Response("Présentation introuvable.", { status: 404 });
  }

  const safeName = file.filename.replace(/"/g, "");
  return new Response(new Uint8Array(file.content), {
    headers: {
      "Content-Type": file.contentType || "application/pdf",
      "Content-Disposition": `inline; filename="${safeName}"`,
      "Cache-Control": "no-store",
    },
  });
}
