import { RDV_FOLLOWUP_WHERE_OR } from "@/lib/followups-rdv";

/** Relance créée volontairement depuis la liste Appels. */
export const MANUAL_FOLLOWUP_SOURCE = "MANUAL";

/** Relances à ne pas clôturer automatiquement (post-RDV ou transfert manuel). */
export const AUTO_CLOSE_PROTECTED_FOLLOWUP_WHERE_OR = [
  ...RDV_FOLLOWUP_WHERE_OR,
  { sourceType: MANUAL_FOLLOWUP_SOURCE },
];
