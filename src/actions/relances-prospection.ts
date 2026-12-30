"use server";

import { revalidatePath } from "next/cache";
import { FollowUpStatus, ProspectStatus } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { requireAuth } from "@/lib/auth";
import { createAuditLog } from "@/lib/audit";
import { RETURNED_TO_PROSPECTION_SOURCE } from "@/lib/manual-followup";

const MAX_TRANSFER = 200;
const TRANSFER_NOTE = "Relance transférée vers Prospection";

export async function transferSelectedFollowUpsToProspectionAction(followUpIds: string[]) {
  const user = await requireAuth();
  const ids = [...new Set((followUpIds || []).map((id) => String(id || "").trim()).filter(Boolean))].slice(
    0,
    MAX_TRANSFER
  );

  if (ids.length === 0) {
    return {
      success: false,
      transferred: 0,
      skipped: 0,
      names: [] as string[],
      message: "Sélectionnez au moins une relance.",
    };
  }

  const followUps = await prisma.followUp.findMany({
    where: { id: { in: ids } },
    select: {
      id: true,
      status: true,
      prospectId: true,
      clientId: true,
      prospect: {
        select: {
          id: true,
          companyName: true,
          status: true,
          rawState: true,
          callStatus: true,
          source: true,
        },
      },
    },
  });

  const foundIds = new Set(followUps.map((followUp) => followUp.id));
  let transferred = 0;
  let skipped = ids.filter((id) => !foundIds.has(id)).length;
  const names: string[] = [];
  const transferredProspectIds = new Set<string>();
  const now = new Date();

  for (const followUp of followUps) {
    const prospect = followUp.prospect;
    if (
      !prospect ||
      followUp.clientId ||
      followUp.status !== FollowUpStatus.SCHEDULED ||
      prospect.status === ProspectStatus.CONVERTED
    ) {
      skipped += 1;
      continue;
    }

    if (transferredProspectIds.has(prospect.id)) {
      transferred += 1;
      names.push(prospect.companyName);
      continue;
    }

    const nextRawState =
      prospect.rawState === "TRANSFERE_APPELS" ? null : prospect.rawState;
    const nextCallStatus =
      prospect.callStatus === "TRANSFERE_APPELS" ? null : prospect.callStatus;

    await prisma.prospect.update({
      where: { id: prospect.id },
      data: {
        source: RETURNED_TO_PROSPECTION_SOURCE,
        rawState: nextRawState,
        callStatus: nextCallStatus,
      },
    });

    await prisma.followUp.updateMany({
      where: {
        prospectId: prospect.id,
        status: FollowUpStatus.SCHEDULED,
      },
      data: {
        status: FollowUpStatus.COMPLETED,
        completedAt: now,
        notes: TRANSFER_NOTE,
      },
    });

    transferredProspectIds.add(prospect.id);
    transferred += 1;
    names.push(prospect.companyName);
  }

  await createAuditLog({
    userId: user.id,
    action: "TRANSFER_FOLLOWUPS_TO_PROSPECTION",
    module: "RELANCES",
    details: { transferred, skipped, followUpIds: ids, prospectIds: [...transferredProspectIds] },
  });

  revalidatePath("/relances");
  revalidatePath("/prospection");
  revalidatePath("/appels");
  revalidatePath("/dashboard");

  const parts = [
    transferred > 0 ? `${transferred} relance(s) transférée(s) vers la prospection` : null,
    skipped > 0 ? `${skipped} ignorée(s)` : null,
  ].filter(Boolean);

  return {
    success: transferred > 0,
    transferred,
    skipped,
    names,
    message: parts.join(" · ") || "Aucune relance transférée.",
  };
}

export async function getProspectsReturnedFromRelances() {
  await requireAuth();
  return prisma.prospect.findMany({
    where: {
      source: RETURNED_TO_PROSPECTION_SOURCE,
      status: { not: ProspectStatus.CONVERTED },
    },
    select: {
      id: true,
      companyName: true,
      contactName: true,
      phone: true,
      callStatus: true,
      rawState: true,
    },
    orderBy: { updatedAt: "desc" },
    take: 50,
  });
}
