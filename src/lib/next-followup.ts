type FollowUpLike = {
  id: string;
  scheduledAt: Date | string;
  stepNumber?: number | null;
  status?: string | null;
  prospectId?: string | null;
  clientId?: string | null;
  prospect?: { id: string } | null;
  client?: { id: string } | null;
};

function contactKey(item: FollowUpLike) {
  const prospectId = item.prospectId || item.prospect?.id;
  if (prospectId) return `prospect:${prospectId}`;
  const clientId = item.clientId || item.client?.id;
  if (clientId) return `client:${clientId}`;
  return `followup:${item.id}`;
}

function scheduledTime(item: FollowUpLike) {
  return new Date(item.scheduledAt).getTime();
}

function isEarlier(candidate: FollowUpLike, current: FollowUpLike) {
  const candidateTime = scheduledTime(candidate);
  const currentTime = scheduledTime(current);
  if (candidateTime !== currentTime) return candidateTime < currentTime;
  return (candidate.stepNumber || 0) < (current.stepNumber || 0);
}

/** Keep history, and for each contact keep only the next scheduled follow-up. */
export function keepNextScheduledFollowUp<T extends FollowUpLike>(items: T[]): T[] {
  const chosen = new Map<string, T>();

  for (const item of items) {
    if (item.status && item.status !== "SCHEDULED") continue;
    const key = contactKey(item);
    const current = chosen.get(key);
    if (!current || isEarlier(item, current)) chosen.set(key, item);
  }

  return items.filter((item) => {
    if (item.status && item.status !== "SCHEDULED") return true;
    return chosen.get(contactKey(item))?.id === item.id;
  });
}
