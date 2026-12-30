import { RDV_FOLLOWUP_WHERE_OR } from "@/lib/followups-rdv";

/** Relance créée volontairement depuis la liste Appels. */
export const MANUAL_FOLLOWUP_SOURCE = "MANUAL";

/** Appel ou relance programmé depuis le bureau commercial. */
export const COMMERCIAL_CALL_SOURCE = "COMMERCIAL_CALL";
export const COMMERCIAL_RELANCE_SOURCE = "COMMERCIAL_RELANCE";

/** Prospect renvoyé depuis Relances vers Prospection. */
export const RETURNED_TO_PROSPECTION_SOURCE = "RETOUR_PROSPECTION";

export const PROGRAMMED_COMMERCIAL_SOURCES = [
  COMMERCIAL_CALL_SOURCE,
  COMMERCIAL_RELANCE_SOURCE,
] as const;

export function isProgrammedCommercialFollowUp(sourceType?: string | null): boolean {
  return sourceType === COMMERCIAL_CALL_SOURCE || sourceType === COMMERCIAL_RELANCE_SOURCE;
}

/** Relances à ne pas clôturer automatiquement (post-RDV, transfert manuel ou programmation commerciale). */
export const AUTO_CLOSE_PROTECTED_FOLLOWUP_WHERE_OR = [
  ...RDV_FOLLOWUP_WHERE_OR,
  { sourceType: MANUAL_FOLLOWUP_SOURCE },
  { sourceType: { in: [...PROGRAMMED_COMMERCIAL_SOURCES] } },
];
