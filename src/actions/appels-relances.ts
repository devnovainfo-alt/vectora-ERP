"use server";

import { revalidatePath } from "next/cache";
import { FollowUpStatus, ProspectStatus } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { requireAuth } from "@/lib/auth";
import { createAuditLog } from "@/lib/audit";
import { isProspectNotInterested } from "@/lib/followup-eligibility";
import { MANUAL_FOLLOWUP_SOURCE } from "@/lib/manual-followup";

const MAX_TRANSFER = 200;

export async function transferSelectedProspectsToRelancesAction(prospectIds: string[]) {
  const user = await requireAuth();
  const ids = [...new Set((prospectIds || []).map((id) => String(id || "").trim()).filter(Boolean))].slice(
    0,
    MAX_TRANSFER
  );

  if (ids.length === 0) {
    return {
      success: false,
      transferred: 0,
      alreadyPresent: 0,
      skipped: 0,
      names: [] as string[],
      message: "Sélectionnez au moins un prospect.",
    };
  }

  const prospects = await prisma.prospect.findMany({
    where: { id: { in: ids } },
    select: {
      id: true,
      companyName: true,
      assignedToId: true,
      rawState: true,
      callStatus: true,
      status: true,
      followUps: {
        where: { status: FollowUpStatus.SCHEDULED },
        select: { id: true },
        take: 1,
      },
    },
  });

  const foundIds = new Set(prospects.map((prospect) => prospect.id));
  let transferred = 0;
  let alreadyPresent = 0;
  let skipped = ids.filter((id) => !foundIds.has(id)).length;
  const names: string[] = [];
  const now = new Date();

  for (const prospect of prospects) {
    if (
      prospect.status === ProspectStatus.CONVERTED ||
      isProspectNotInterested(prospect)
    ) {
      skipped += 1;
      continue;
    }

    if (prospect.followUps.length > 0) {
      alreadyPresent += 1;
      names.push(prospect.companyName);
      continue;
    }

    await prisma.followUp.create({
      data: {
        prospectId: prospect.id,
        userId: prospect.assignedToId || user.id,
        stepNumber: 1,
        sourceType: MANUAL_FOLLOWUP_SOURCE,
        delayLabel: "manuel",
        scheduledAt: now,
        status: FollowUpStatus.SCHEDULED,
        notes: "Relance manuelle depuis la liste Appels",
      },
    });
    transferred += 1;
    names.push(prospect.companyName);
  }

  await createAuditLog({
    userId: user.id,
    action: "TRANSFER_PROSPECTS_TO_RELANCES",
    module: "APPELS",
    details: { transferred, alreadyPresent, skipped, prospectIds: ids },
  });

  revalidatePath("/appels");
  revalidatePath("/relances");
  revalidatePath("/dashboard");

  const parts = [
    transferred > 0 ? `${transferred} prospect(s) transféré(s) vers les relances` : null,
    alreadyPresent > 0 ? `${alreadyPresent} déjà présent(s) dans les relances` : null,
    skipped > 0 ? `${skipped} ignoré(s)` : null,
  ].filter(Boolean);

  return {
    success: transferred + alreadyPresent > 0,
    transferred,
    alreadyPresent,
    skipped,
    names,
    message: parts.join(" · ") || "Aucun prospect transféré.",
  };
}
