import { NextResponse } from "next/server";
import { getMobileReleaseInfo } from "@/lib/mobile-release-server";

export const dynamic = "force-dynamic";

export async function GET() {
  return NextResponse.json(getMobileReleaseInfo(), {
    headers: {
      "Cache-Control": "no-store, no-cache, must-revalidate",
    },
  });
}
