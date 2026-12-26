export const RDV_FOLLOWUP_WHERE_OR = [
  { sourceType: { in: ["RDV_COMPLETED", "RDV_CANCELLED"] } },
  { notes: { contains: "RDV EFFECTU" } },
  { notes: { contains: "RDV ANNUL" } },
];

export type FollowUpCategory = "PROSPECTION" | "RDV_COMPLETED" | "RDV_CANCELLED";

export interface RdvFollowUpScheduleItem {
  stepNumber: number;
  scheduledAt: Date;
  sourceType: "RDV_COMPLETED" | "RDV_CANCELLED";
  delayLabel: string;
  notes: string;
}

/**
 * Adds N calendar days to a reference date and normalizes time to 10:00 local time.
 */
export function addDaysAtTenAm(baseDate: Date, days: number): Date {
  const result = new Date(baseDate.getTime());
  result.setDate(result.getDate() + days);
  result.setHours(10, 0, 0, 0);
  return result;
}

/**
 * Adds N calendar months while clamping end-of-month overflow (e.g. Jan 31 + 1 month -> Feb 28/29),
 * and normalizes time to 10:00 local time.
 */
export function addMonthsAtTenAm(baseDate: Date, months: number): Date {
  const result = new Date(baseDate.getTime());
  const originalDay = result.getDate();
  result.setDate(1);
  result.setMonth(result.getMonth() + months);
  const lastDayOfTargetMonth = new Date(result.getFullYear(), result.getMonth() + 1, 0).getDate();
  result.setDate(Math.min(originalDay, lastDayOfTargetMonth));
  result.setHours(10, 0, 0, 0);
  return result;
}

/**
 * Generates the automated follow-up schedule for a completed or cancelled appointment:
 * - COMPLETED (Passage / RDV effectué) : +1 semaine, +1 mois, +3 mois
 * - CANCELLED (RDV annulé) : +1 jour, +2 jours, +3 jours
 * Only the next step is scheduled. The following step is created when the current one is done.
 */
export function buildRdvFollowUpSchedule(
  status: "COMPLETED" | "CANCELLED",
  refDate: Date,
  remark: string
): RdvFollowUpScheduleItem[] {
  const cleanRemark = (remark || "").trim();

  if (status === "COMPLETED") {
    const suffix = cleanRemark || "Passage / RDV effectué";
    return [
      {
        stepNumber: 1,
        scheduledAt: addDaysAtTenAm(refDate, 7),
        sourceType: "RDV_COMPLETED",
        delayLabel: "1 semaine",
        notes: `[RDV EFFECTUÉ • +1 semaine] ${suffix}`,
      },
      {
        stepNumber: 2,
        scheduledAt: addMonthsAtTenAm(refDate, 1),
        sourceType: "RDV_COMPLETED",
        delayLabel: "1 mois",
        notes: `[RDV EFFECTUÉ • +1 mois] ${suffix}`,
      },
      {
        stepNumber: 3,
        scheduledAt: addMonthsAtTenAm(refDate, 3),
        sourceType: "RDV_COMPLETED",
        delayLabel: "3 mois",
        notes: `[RDV EFFECTUÉ • +3 mois] ${suffix}`,
      },
    ];
  }

  const suffix = cleanRemark || "Rendez-vous annulé";
  return [
    {
      stepNumber: 1,
      scheduledAt: addDaysAtTenAm(refDate, 1),
      sourceType: "RDV_CANCELLED",
      delayLabel: "1 jour",
      notes: `[RDV ANNULÉ • +1 jour] ${suffix}`,
    },
    {
      stepNumber: 2,
      scheduledAt: addDaysAtTenAm(refDate, 2),
      sourceType: "RDV_CANCELLED",
      delayLabel: "2 jours",
      notes: `[RDV ANNULÉ • +2 jours] ${suffix}`,
    },
    {
      stepNumber: 3,
      scheduledAt: addDaysAtTenAm(refDate, 3),
      sourceType: "RDV_CANCELLED",
      delayLabel: "3 jours",
      notes: `[RDV ANNULÉ • +3 jours] ${suffix}`,
    },
  ];
}

/**
 * Classifies a follow-up into RDV_COMPLETED, RDV_CANCELLED, or PROSPECTION.
 * Supports both explicit sourceType and legacy note prefixes.
 */
export function classifyFollowUpCategory(item: {
  sourceType?: string | null;
  appointment?: { status?: string | null } | null;
  notes?: string | null;
}): FollowUpCategory {
  if (item.sourceType === "RDV_COMPLETED") return "RDV_COMPLETED";
  if (item.sourceType === "RDV_CANCELLED") return "RDV_CANCELLED";

  const notesUpper = (item.notes || "").toUpperCase();
  if (notesUpper.includes("[RDV EFFECTU")) return "RDV_COMPLETED";
  if (notesUpper.includes("[RDV ANNUL")) return "RDV_CANCELLED";

  if (item.sourceType === "PROSPECTION") return "PROSPECTION";

  if (item.appointment?.status === "COMPLETED") return "RDV_COMPLETED";
  if (item.appointment?.status === "CANCELLED") return "RDV_CANCELLED";

  return "PROSPECTION";
}

export function isRdvFollowUp(item: {
  sourceType?: string | null;
  appointment?: { status?: string | null } | null;
  notes?: string | null;
}): boolean {
  return classifyFollowUpCategory(item) !== "PROSPECTION";
}

export function getRdvFollowUpDelayBadge(item: {
  sourceType?: string | null;
  delayLabel?: string | null;
  stepNumber: number;
  appointment?: { status?: string | null } | null;
  notes?: string | null;
}): string {
  if (item.delayLabel && item.delayLabel.trim()) {
    return `+${item.delayLabel.trim()}`;
  }

  const category = classifyFollowUpCategory(item);
  const notes = item.notes || "";

  if (category === "RDV_COMPLETED") {
    if (notes.includes("1 semaine")) return "+1 semaine";
    if (notes.includes("1 mois")) return "+1 mois";
    if (notes.includes("3 mois")) return "+3 mois";
    if (item.stepNumber === 1) return "+1 semaine";
    if (item.stepNumber === 2) return "+1 mois";
    if (item.stepNumber === 3) return "+3 mois";
  }

  if (category === "RDV_CANCELLED") {
    if (notes.includes("1 jour")) return "+1 jour";
    if (notes.includes("2 jours")) return "+2 jours";
    if (notes.includes("3 jours")) return "+3 jours";
    if (item.stepNumber === 1) return "+1 jour";
    if (item.stepNumber === 2) return "+2 jours";
    if (item.stepNumber === 3) return "+3 jours";
  }

  return `Étape ${item.stepNumber}`;
}

export function nextRdvFollowUpStep(
  status: "COMPLETED" | "CANCELLED",
  currentStep: number,
  refDate: Date,
  remark: string
): RdvFollowUpScheduleItem | null {
  return (
    buildRdvFollowUpSchedule(status, refDate, remark).find(
      (item) => item.stepNumber === currentStep + 1
    ) || null
  );
}
