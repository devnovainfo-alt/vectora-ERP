import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { searchProspectPickerAction } from "@/actions/prospects";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Non authentifié" }, { status: 401 });
  const query = new URL(request.url).searchParams.get("q") || "";
  const result = await searchProspectPickerAction(query, 60);
  return NextResponse.json(result, { headers: { "Cache-Control": "no-store" } });
}
