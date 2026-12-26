import { createHash } from "node:crypto";
import type { OfferType } from "@prisma/client";
import { WEEKLY_QUOTAS_BY_OFFER, type PackDeliverables, type PlannedFormat } from "@/lib/aiContentGenerator";
import { getStoredEditorialPlan } from "@/lib/utils";

const DAY = 86400000;

export type WeeklyPublication = {
  id: string;
  format: PlannedFormat;
  title: string;
  description: string;
  dueDate: string;
};

export function getPublicationWeek(now: Date = new Date()) {
  // Algeria remains at UTC+1 throughout the year.
  const local = new Date(now.getTime() + 3600000);
  const sunday = Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate() - local.getUTCDay());
  const date = new Date(sunday);
  return {
    key: date.toISOString().slice(0, 10),
    sunday,
    start: new Date(sunday - 3600000),
    end: new Date(sunday + 7 * DAY - 3600000),
    monthKey: `${date.getUTCFullYear()}_${String(date.getUTCMonth() + 1).padStart(2, "0")}`,
    // Each month has exactly one Sunday in days 1–7, 8–14, 15–21 and 22–28.
    weekIndex: Math.floor((date.getUTCDate() - 1) / 7),
    dayIndex: local.getUTCDay(),
  };
}

export function getClientPublicationQuota(client: { offerType: OfferType; notes?: string | null }): PackDeliverables {
  const base = (WEEKLY_QUOTAS_BY_OFFER[client.offerType] || WEEKLY_QUOTAS_BY_OFFER.STARTER).deliverables;
  if (client.offerType !== "CUSTOM" || !client.notes) return { ...base };
  const marker = "📋 Devis & Livrables Pack Sur Mesure :";
  const index = client.notes.indexOf(marker);
  if (index < 0) return { ...base };

  const result: PackDeliverables = { carousels: 0, maquettes: 0, reels: 0, voiceOver: 0 };
  for (const line of client.notes.slice(index + marker.length).split(/\r?\n/)) {
    if (line.includes("💰") || line.includes("💳")) break;
    if (!line.trim().startsWith("•")) continue;
    const text = line.trim().slice(1).trim();
    if (/\/\s*(an|année)\b/i.test(text)) continue;
    const match = text.match(/^(\d+)\s+/);
    const weekly = /\/\s*semaine\b/i.test(text);
    const monthly = /\/\s*mois\b/i.test(text);
    if (!monthly && !weekly) continue;
    const count = Math.min(100, Number(match?.[1] || 1)) * (weekly ? 4 : 1);
    if (/reel/i.test(text)) result.reels += count;
    else if (/carrousel|carousel/i.test(text)) result.carousels += count;
    else if (/maquette|post/i.test(text)) result.maquettes += count;
    if (/voix\s*off/i.test(text)) result.voiceOver += count;
  }
  return result;
}

export function buildPublicationWeeks(d: PackDeliverables): PlannedFormat[][] {
  const remaining: Record<PlannedFormat, number> = {
    STATIC_POST: d.maquettes,
    CAROUSEL: d.carousels,
    REEL_9_16: d.reels,
  };
  const order: PlannedFormat[] = ["STATIC_POST", "CAROUSEL", "REEL_9_16"];
  const sequence: PlannedFormat[] = [];
  while (order.some((f) => remaining[f] > 0)) {
    for (const f of order) {
      if (remaining[f] > 0) {
        sequence.push(f);
        remaining[f]--;
      }
    }
  }
  const weeks: PlannedFormat[][] = [[], [], [], []];
  sequence.forEach((f, i) => weeks[Math.min(3, Math.floor((i * 4) / sequence.length))].push(f));
  return weeks;
}

export function existingPublicationFormat(title: string): PlannedFormat | "GENERIC" | null {
  if (/recouvrement|règlement|reglement|renouvellement|facture|paiement|shooting/i.test(title)) return null;
  if (/\breels?\b/i.test(title)) return "REEL_9_16";
  if (/carrousel|carousel/i.test(title)) return "CAROUSEL";
  if (/maquette|post\s+(visuel|image|statique)/i.test(title)) return "STATIC_POST";
  if (/publication/i.test(title)) return "GENERIC";
  return null;
}

const LABELS: Record<PlannedFormat, string> = {
  STATIC_POST: "🖼️ Maquette",
  CAROUSEL: "📑 Carrousel",
  REEL_9_16: "🎬 Reel 9:16",
};

export function planClientPublications(
  client: {
    id: string;
    companyName: string;
    offerType: OfferType;
    notes?: string | null;
    contractStart?: Date | null;
  },
  packName: string,
  now: Date,
  existingTasks: { title: string }[] = []
): WeeklyPublication[] {
  const week = getPublicationWeek(now);
  if (week.weekIndex > 3) return [];
  const quota = getClientPublicationQuota(client);
  const weeks = buildPublicationWeeks(quota);
  const formats = weeks[week.weekIndex];
  const editorial = getStoredEditorialPlan(client.notes, week.monthKey);
  const editorialPublications: any[] = Array.isArray(editorial?.publications)
    ? editorial.publications.filter((p: any) => p && Number(p.week) === week.weekIndex + 1)
    : [];

  const existing = existingTasks
    .map((t) => existingPublicationFormat(t.title))
    .filter((f): f is PlannedFormat | "GENERIC" => f !== null);

  let previousReels = weeks.slice(0, week.weekIndex).flat().filter((f) => f === "REEL_9_16").length;
  const usedEditorial = new Set<number>();
  const result: WeeklyPublication[] = [];

  // Remove exact matches first, then generic publication tasks.
  const covered = new Set<number>();
  formats.forEach((format, i) => {
    const found = existing.indexOf(format);
    if (found >= 0) {
      covered.add(i);
      existing.splice(found, 1);
    }
  });
  formats.forEach((_, i) => {
    if (covered.has(i)) return;
    const found = existing.indexOf("GENERIC");
    if (found >= 0) {
      covered.add(i);
      existing.splice(found, 1);
    }
  });

  formats.forEach((format, i) => {
    const voiceOver = format === "REEL_9_16" && previousReels++ < quota.voiceOver;
    const editorialIndex = editorialPublications.findIndex((p, idx) => !usedEditorial.has(idx) && p.format === format);
    const proposal = editorialIndex >= 0 ? editorialPublications[editorialIndex] : null;
    if (editorialIndex >= 0) usedEditorial.add(editorialIndex);

    // Algerian working week: Sunday through Thursday.
    const firstDay = week.dayIndex;
    const availableDays = Math.max(1, 5 - firstDay);
    const offset =
      formats.length === 1
        ? firstDay
        : firstDay + Math.round((i * (availableDays - 1)) / (formats.length - 1));
    let due = new Date(week.sunday + offset * DAY);

    if (covered.has(i)) return;
    if (client.contractStart) {
      const contractKey = client.contractStart.toISOString().slice(0, 10);
      if (due.toISOString().slice(0, 10) < contractKey) {
        const contractDay = new Date(`${contractKey}T00:00:00.000Z`);
        if (contractDay.getTime() >= week.sunday + 7 * DAY) return;
        due = contractDay;
      }
    }

    const subject = typeof proposal?.title === "string" ? proposal.title.trim() : "";
    const label = LABELS[format];
    const details = [
      `Publication programmée automatiquement pour la semaine du ${week.key.split("-").reverse().join("/")}.`,
      `Client : ${client.companyName}`,
      `Abonnement : ${packName}`,
      `Format : ${label}${voiceOver ? " avec voix off" : ""}`,
    ];
    if (proposal?.theme) details.push(`Thème : ${proposal.theme}`);
    if (proposal?.hook) details.push(`Accroche : ${proposal.hook}`);

    result.push({
      id: createHash("sha256").update(`weekly-publication:${client.id}:${week.key}:${i}`).digest("hex").slice(0, 32),
      format,
      title: `${label}${voiceOver ? " avec voix off" : ""} — ${client.companyName}${subject ? ` — ${subject}` : ""}`,
      description: details.join("\n"),
      dueDate: due.toISOString(),
    });
  });
  return result;
}
