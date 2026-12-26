import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { loadPackCatalog } from "@/lib/packs-server";

export const dynamic = "force-dynamic";

export async function GET() {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Non authentifié" }, { status: 401 });
  const catalog = await loadPackCatalog();
  return NextResponse.json(catalog, { headers: { "Cache-Control": "no-store" } });
}
