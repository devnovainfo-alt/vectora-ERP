import { z } from "zod";
import { OFFER_DETAILS, OFFER_TYPES } from "@/lib/constants";
import { WEEKLY_QUOTAS_BY_OFFER } from "@/lib/aiContentGenerator";

export const PACK_IDS = ["STARTER", "SILVER", "GOLD", "CUSTOM"] as const;
export type PackId = (typeof PACK_IDS)[number];

const count = z.number().int().min(0).max(100);

export const packSchema = z.object({
  name: z.string().trim().min(1, "Le nom du pack est obligatoire.").max(80),
  tagline: z.string().trim().max(160),
  monthlyPrice: z.number().finite().min(0).max(100000000),
  views: z.string().trim().max(80),
  popular: z.boolean(),
  website: z.enum(["INCLUDED", "OPTIONAL", "NONE"]),
  websiteOptionPrice: z.number().finite().min(0).max(100000000),
  maquettes: count,
  reels: count,
  carousels: count,
  voiceOver: count,
  extraFeatures: z.array(z.string().trim().min(1).max(300)).max(50),
});

export type PackConfig = z.infer<typeof packSchema>;
export type PackCatalog = Record<PackId, PackConfig>;

export function formatPackPrice(value: number) {
  return value.toLocaleString("fr-FR");
}

function plural(n: number, singular: string, multiple: string) {
  return `${n} ${n > 1 ? multiple : singular}`;
}

export function packFeatures(id: PackId, p: PackConfig): string[] {
  if (id === "CUSTOM") return [...p.extraFeatures];
  const features: string[] = [];
  if (p.maquettes) features.push(plural(p.maquettes, "Maquette", "Maquettes"));
  if (p.reels) features.push(plural(p.reels, "vidéo Reel", "vidéos Reels"));
  if (p.carousels) features.push(plural(p.carousels, "carrousel", "carrousels"));
  if (p.voiceOver) features.push(`${p.voiceOver} voix off`);
  return [...features, ...p.extraFeatures];
}

let currentCatalog: PackCatalog | null = null;

export function getCurrentPacks(): PackCatalog {
  if (currentCatalog) return structuredClone(currentCatalog);
  const result = {} as PackCatalog;
  for (const id of PACK_IDS) {
    const o = OFFER_DETAILS[id];
    const d = WEEKLY_QUOTAS_BY_OFFER[id].deliverables;
    result[id] = {
      name: o.name,
      tagline: o.tagline,
      monthlyPrice: o.monthlyPrice,
      views: o.views,
      popular: Boolean(o.popular),
      website: o.hasWebsiteIncluded ? "INCLUDED" : o.canAddWebsiteOption ? "OPTIONAL" : "NONE",
      websiteOptionPrice: o.websiteOptionPrice,
      maquettes: d.maquettes,
      reels: d.reels,
      carousels: d.carousels,
      voiceOver: d.voiceOver,
      extraFeatures: id === "CUSTOM" ? [...o.features] : o.features.filter((f) => !/^\d+ (Maquettes?|vidéos? Reels?|carrousels?|voix off)$/.test(f)),
    };
  }
  return result;
}

export function applyPacks(catalog: PackCatalog) {
  currentCatalog = structuredClone(catalog);
  for (const id of PACK_IDS) {
    const p = catalog[id];
    if (!p) continue;
    const o = OFFER_DETAILS[id];
    const q = WEEKLY_QUOTAS_BY_OFFER[id];
    const monthly = p.maquettes + p.reels + p.carousels;
    const weekly = Math.ceil(monthly / 4);

    o.name = p.name;
    o.badgeName = id === "CUSTOM" ? p.name : p.name.replace(/^Pack\s+/i, "");
    o.tagline = p.tagline;
    o.monthlyPrice = p.monthlyPrice;
    o.views = p.views;
    o.popular = p.popular;
    o.hasWebsiteIncluded = p.website === "INCLUDED";
    o.canAddWebsiteOption = p.website === "OPTIONAL";
    o.websiteOptionPrice = p.website === "OPTIONAL" ? p.websiteOptionPrice : 0;
    o.features = packFeatures(id, p);

    OFFER_TYPES[id] =
      id === "CUSTOM" && p.monthlyPrice === 0
        ? `${p.name} (Sur mesure)`
        : `${p.name} (${formatPackPrice(p.monthlyPrice)} DA)`;

    const parts: string[] = [];
    if (p.maquettes) parts.push(plural(p.maquettes, "Maquette", "Maquettes"));
    if (p.reels) parts.push(`${p.reels} Reels`.replace(/^1 Reels$/, "1 Reel"));
    if (p.carousels) parts.push(plural(p.carousels, "Carrousel", "Carrousels"));

    q.weekly = weekly;
    q.monthly = monthly;
    q.label =
      id === "CUSTOM"
        ? p.name === "Offre Personnalisée" ? "Pack Sur-Mesure" : p.name
        : `${p.name} (${weekly} ${weekly > 1 ? "pubs" : "pub"} / sem)`;
    q.tagline = p.tagline;
    q.details =
      id === "CUSTOM"
        ? parts.length
          ? `Composition personnalisée (${parts.join(" + ")})`
          : "Composition personnalisée"
        : `${parts.join(" + ") || "Aucune publication"}${p.voiceOver ? ` (${p.voiceOver} Voix off)` : ""}`;
    q.deliverables = {
      carousels: p.carousels,
      maquettes: p.maquettes,
      reels: p.reels,
      voiceOver: p.voiceOver,
    };
    q.features = {
      ...q.features,
      tagline: p.tagline,
      viewsTarget: p.views,
      proWebsite: p.website === "INCLUDED",
    };
  }
}

export function packPrice(id: string, withWebsite = false): number {
  const p = OFFER_DETAILS[id as PackId];
  if (!p) return 0;
  return p.monthlyPrice + (withWebsite && p.canAddWebsiteOption ? p.websiteOptionPrice : 0);
}
