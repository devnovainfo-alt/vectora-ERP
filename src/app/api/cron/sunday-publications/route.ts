import { NextRequest, NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { scheduleWeeklyPublications } from "@/lib/weeklyPublicationsServer";
import { getPublicationWeek } from "@/lib/weeklyPublications";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function GET(request: NextRequest) {
  const expectedSecret = process.env.CRON_SECRET;
  if (expectedSecret) {
    if (request.headers.get("authorization") !== `Bearer ${expectedSecret}`) {
      return NextResponse.json({ success: false, error: "Non autorisé." }, { status: 401 });
    }
  }

  const now = new Date();
  if (getPublicationWeek(now).dayIndex !== 0) {
    return NextResponse.json({ success: true, skipped: true, message: "La programmation automatique a lieu le dimanche." });
  }

  try {
    const result = await scheduleWeeklyPublications(now);
    revalidatePath("/production");
    revalidatePath("/rendez-vous");
    revalidatePath("/clients");
    revalidatePath("/abonnements");
    return NextResponse.json(result, { status: result.success ? 200 : 500 });
  } catch (error) {
    console.error("Erreur du cron des publications du dimanche :", error);
    return NextResponse.json({ success: false, error: "Impossible de programmer les publications." }, { status: 500 });
  }
}
