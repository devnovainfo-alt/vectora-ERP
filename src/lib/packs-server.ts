import { cache } from "react";
import { prisma } from "@/lib/prisma";
import {
  PACK_IDS,
  applyPacks,
  getCurrentPacks,
  packSchema,
  type PackCatalog,
  type PackConfig,
  type PackId,
} from "@/lib/packs";

const defaults: PackCatalog = getCurrentPacks();

type PackCache = {
  catalog: PackCatalog | null;
  expiresAt: number;
  pending: Promise<PackCatalog> | null;
  version: number;
};

const globalCache = globalThis as typeof globalThis & { __agencyPackCache?: PackCache };
const state: PackCache = (globalCache.__agencyPackCache ??= {
  catalog: null,
  expiresAt: 0,
  pending: null,
  version: 0,
});

const CACHE_TTL_MS = 10_000;

export async function readPackCatalog(): Promise<PackCatalog> {
  const result: any = await prisma.$runCommandRaw({
    find: "AgencyPackSettings",
    filter: {},
  });
  const catalog: PackCatalog = structuredClone(defaults);
  for (const row of result?.cursor?.firstBatch || []) {
    if (!PACK_IDS.includes(row._id)) continue;
    try {
      const parsed = packSchema.safeParse(JSON.parse(row.data));
      if (parsed.success) catalog[row._id as PackId] = parsed.data;
    } catch {
      console.error("Configuration de pack illisible :", row._id);
    }
  }
  return catalog;
}

export function rememberPackCatalog(catalog: PackCatalog) {
  state.version++;
  state.catalog = structuredClone(catalog);
  state.expiresAt = Date.now() + CACHE_TTL_MS;
  state.pending = null;
  applyPacks(catalog);
}

export const loadPackCatalog = cache(async (): Promise<PackCatalog> => {
  try {
    if (state.catalog && Date.now() < state.expiresAt) {
      applyPacks(state.catalog);
      return structuredClone(state.catalog);
    }
    if (!state.pending) {
      const version = state.version;
      const pending = readPackCatalog()
        .then((catalog) => {
          if (version !== state.version && state.catalog) return state.catalog;
          state.catalog = catalog;
          state.expiresAt = Date.now() + CACHE_TTL_MS;
          return catalog;
        })
        .finally(() => {
          if (state.pending === pending) state.pending = null;
        });
      state.pending = pending;
    }
    const catalog = await state.pending;
    applyPacks(catalog);
    return structuredClone(catalog);
  } catch (error) {
    console.error("Erreur de chargement des packs :", error);
    const catalog = structuredClone(state.catalog || defaults);
    applyPacks(catalog);
    return catalog;
  }
});

export async function writePack(id: PackId, pack: PackConfig, userId: string) {
  const result: any = await prisma.$runCommandRaw({
    update: "AgencyPackSettings",
    updates: [
      {
        q: { _id: id },
        u: {
          $set: {
            data: JSON.stringify(pack),
            updatedBy: userId,
            updatedAt: { $date: new Date().toISOString() },
          },
        },
        upsert: true,
      },
    ],
  });
  state.version++;
  state.expiresAt = 0;
  state.pending = null;
  if (result?.ok === 0 || result?.writeErrors?.length || result?.writeConcernError) {
    throw new Error("Impossible d'enregistrer le pack dans la base de données.");
  }
}
