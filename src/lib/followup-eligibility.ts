import { ProspectStatus } from "@prisma/client";

export function normalizeFollowUpLabel(value?: string | null): string {
  return String(value || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, " ")
    .trim();
}

export function isNotInterestedLabel(value?: string | null): boolean {
  const label = normalizeFollowUpLabel(value);
  if (!label) return false;
  return (
    label.includes("PAS INTERESSE") ||
    label.includes("PAS INTERESS") ||
    label.includes("NON INTERESSE") ||
    label.includes("NOT INTERESTED") ||
    label === "REFUS" ||
    label.startsWith("REFUS ") ||
    label.includes(" REFUS")
  );
}

export function isCancelledRdvCallComment(comment?: string | null): boolean {
  return normalizeFollowUpLabel(comment).includes("RDV ANNULE");
}

export function isProspectNotInterested(input: {
  rawState?: string | null;
  callStatus?: string | null;
  status?: ProspectStatus | string | null;
}): boolean {
  if (input.status === ProspectStatus.NOT_INTERESTED || input.status === "NOT_INTERESTED") {
    return true;
  }
  return isNotInterestedLabel(input.rawState) || isNotInterestedLabel(input.callStatus);
}

export function isProspectUnreachable(input: {
  rawState?: string | null;
  callStatus?: string | null;
  status?: ProspectStatus | string | null;
}): boolean {
  if (isProspectNotInterested(input)) return false;
  if (input.status === ProspectStatus.CONVERTED || input.status === "CONVERTED") return false;
  const rawState = normalizeFollowUpLabel(input.rawState);
  const callStatus = normalizeFollowUpLabel(input.callStatus);
  if (rawState.includes("CONVERTI") || rawState.includes("RDV EFFECTUE") || rawState.includes("RDV ANNULE")) {
    return false;
  }
  return callStatus.includes("INJOIGNABLE") || rawState.includes("INJOIGNABLE");
}

export function unreachableFollowUpDate(from?: Date | string | null): Date {
  const base = from ? new Date(from) : new Date();
  const start = Number.isNaN(base.getTime()) ? new Date() : base;
  return new Date(start.getTime() + 24 * 60 * 60 * 1000);
}

/**
 * Un prospect entre en relance seulement s'il a été contacté,
 * et jamais s'il est pas intéressé, sans contact, converti, ou déjà en suivi post-RDV.
 */
export function isProspectContactedForRelance(
  rawState?: string | null,
  callStatus?: string | null,
  status?: ProspectStatus | string | null
): boolean {
  const rs = normalizeFollowUpLabel(rawState);
  const cs = normalizeFollowUpLabel(callStatus);
  const st = status || ProspectStatus.NEW;

  if (
    rs.includes("PAS DE CONTACT") ||
    cs === "PAS DE CONTACT" ||
    cs === "PAS DE REPONSE" ||
    cs === "INJOIGNABLE" ||
    cs === "NE REPEND PAS" ||
    cs === "OCCUPE" ||
    cs === "NON EFFECTUE"
  ) {
    return false;
  }

  if (isProspectNotInterested({ rawState, callStatus, status })) {
    return false;
  }

  if (
    st === ProspectStatus.CONVERTED ||
    rs.includes("CONVERTI") ||
    rs.includes("RDV EFFECTUE") ||
    rs.includes("RDV ANNULE")
  ) {
    return false;
  }

  return (
    cs === "EFFECTUE" ||
    cs === "A RAPPELER" ||
    (rs.includes("INTERESSE") && !isNotInterestedLabel(rawState)) ||
    rs.includes("INTERRESE") ||
    rs.includes("A RAPPELER") ||
    rs.includes("RDV") ||
    rs.includes("JSP") ||
    rs.includes("EFFECTUE") ||
    st === ProspectStatus.INTERESTED ||
    st === ProspectStatus.MEETING_SCHEDULED ||
    st === ProspectStatus.CONTACTED
  );
}
