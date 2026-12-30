import { prisma } from "@/lib/prisma";
import { CallResult, FollowUpStatus } from "@prisma/client";
import {
  isCancelledRdvCallComment,
  isProspectNotInterested,
} from "@/lib/followup-eligibility";

const NOT_INTERESTED_FOLLOW_UP_NOTE =
  "Relance clôturée : contact marqué pas intéressé";

export async function isClientNotInterested(clientId: string): Promise<boolean> {
  const latestCall = await prisma.call.findFirst({
    where: { clientId },
    orderBy: { calledAt: "desc" },
    select: { result: true, comment: true },
  });
  if (!latestCall || latestCall.result !== CallResult.NOT_INTERESTED) {
    return false;
  }
  return !isCancelledRdvCallComment(latestCall.comment);
}

export async function assertCanAddToFollowUp(params: {
  prospectId?: string | null;
  clientId?: string | null;
}) {
  if (params.prospectId) {
    const prospect = await prisma.prospect.findUnique({
      where: { id: params.prospectId },
      select: { rawState: true, callStatus: true, status: true },
    });
    if (!prospect) {
      throw new Error("Prospect introuvable.");
    }
    if (isProspectNotInterested(prospect)) {
      throw new Error("Ce contact est marqué pas intéressé et ne peut pas être ajouté à la relance.");
    }
  }

  if (params.clientId && (await isClientNotInterested(params.clientId))) {
    throw new Error("Ce client est marqué pas intéressé et ne peut pas être ajouté à la relance.");
  }
}

export async function closeScheduledFollowUpsForContact(params: {
  prospectId?: string | null;
  clientId?: string | null;
  exceptFollowUpId?: string | null;
}) {
  const contactFilter = params.prospectId
    ? { prospectId: params.prospectId }
    : params.clientId
      ? { clientId: params.clientId }
      : null;
  if (!contactFilter) return 0;

  const result = await prisma.followUp.updateMany({
    where: {
      ...contactFilter,
      status: FollowUpStatus.SCHEDULED,
      ...(params.exceptFollowUpId ? { id: { not: params.exceptFollowUpId } } : {}),
    },
    data: {
      status: FollowUpStatus.LOST,
      notes: NOT_INTERESTED_FOLLOW_UP_NOTE,
    },
  });
  return result.count;
}

export async function closeNotInterestedFollowUpsDetailed(): Promise<{
  count: number;
  prospectIds: string[];
  clientIds: string[];
}> {
  const scheduled = await prisma.followUp.findMany({
    where: {
      status: FollowUpStatus.SCHEDULED,
      OR: [{ prospectId: { not: null } }, { clientId: { not: null } }],
    },
    select: {
      id: true,
      prospectId: true,
      clientId: true,
    },
  });

  const prospectIds = [
    ...new Set(scheduled.map((followUp) => followUp.prospectId).filter((id): id is string => Boolean(id))),
  ];
  const prospects = prospectIds.length
    ? await prisma.prospect.findMany({
        where: { id: { in: prospectIds } },
        select: { id: true, rawState: true, callStatus: true, status: true },
      })
    : [];
  const prospectById = new Map(prospects.map((prospect) => [prospect.id, prospect]));

  const prospectFollowUpIds = scheduled
    .filter((followUp) => {
      const prospect = followUp.prospectId ? prospectById.get(followUp.prospectId) : null;
      return Boolean(prospect && isProspectNotInterested(prospect));
    })
    .map((followUp) => followUp.id);

  const clientIds = [
    ...new Set(scheduled.map((followUp) => followUp.clientId).filter((id): id is string => Boolean(id))),
  ];

  const notInterestedClientIds = new Set<string>();
  if (clientIds.length > 0) {
    const calls = await prisma.call.findMany({
      where: { clientId: { in: clientIds } },
      orderBy: { calledAt: "desc" },
      select: { clientId: true, result: true, comment: true },
    });
    const seen = new Set<string>();
    for (const call of calls) {
      if (!call.clientId || seen.has(call.clientId)) continue;
      seen.add(call.clientId);
      if (call.result === CallResult.NOT_INTERESTED && !isCancelledRdvCallComment(call.comment)) {
        notInterestedClientIds.add(call.clientId);
      }
    }
  }

  const clientFollowUpIds = scheduled
    .filter((followUp) => followUp.clientId && notInterestedClientIds.has(followUp.clientId))
    .map((followUp) => followUp.id);

  const ids = [...new Set([...prospectFollowUpIds, ...clientFollowUpIds])];
  if (ids.length === 0) return { count: 0, prospectIds: [], clientIds: [] };

  const result = await prisma.followUp.updateMany({
    where: { id: { in: ids }, status: FollowUpStatus.SCHEDULED },
    data: {
      status: FollowUpStatus.LOST,
      notes: NOT_INTERESTED_FOLLOW_UP_NOTE,
    },
  });
  const closed = scheduled.filter((followUp) => ids.includes(followUp.id));
  return {
    count: result.count,
    prospectIds: [...new Set(closed.map((followUp) => followUp.prospectId).filter((id): id is string => Boolean(id)))],
    clientIds: [...new Set(closed.map((followUp) => followUp.clientId).filter((id): id is string => Boolean(id)))],
  };
}

export async function closeNotInterestedFollowUps(): Promise<number> {
  const result = await closeNotInterestedFollowUpsDetailed();
  return result.count;
}
