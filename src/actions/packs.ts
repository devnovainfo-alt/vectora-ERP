"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireAuth } from "@/lib/auth";
import { createAuditLog } from "@/lib/audit";
import { userCanOpenDirectionPage } from "@/lib/directionAccess";
import { PACK_IDS, packSchema, type PackCatalog, type PackConfig, type PackId } from "@/lib/packs";
import { readPackCatalog, rememberPackCatalog, writePack } from "@/lib/packs-server";

export async function getPackCatalogAction(): Promise<PackCatalog> {
  await requireAuth();
  const catalog = await readPackCatalog();
  rememberPackCatalog(catalog);
  return catalog;
}

export async function savePackAction(
  id: PackId,
  input: PackConfig
): Promise<{ success: true; catalog: PackCatalog } | { success: false; error: string }> {
  const user = await requireAuth();
  if (
    (user.role !== "ADMIN" && user.role !== "SALES_DIRECTOR") ||
    !(await userCanOpenDirectionPage(user, "AGENCE"))
  ) {
    return { success: false, error: "Vous n'êtes pas autorisé à modifier les packs de l'agence." };
  }

  const parsedId = z.enum(PACK_IDS).safeParse(id);
  const parsed = packSchema.safeParse(input);
  if (!parsedId.success || !parsed.success) {
    return {
      success: false,
      error: "Vérifiez les champs du pack : le nom est obligatoire et les prix et quantités doivent être des nombres positifs ou nuls.",
    };
  }

  try {
    await writePack(parsedId.data, parsed.data, user.id);
    const catalog = await readPackCatalog();
    rememberPackCatalog(catalog);
    await createAuditLog({
      userId: user.id,
      action: "UPDATE_AGENCY_PACK",
      module: "SETTINGS",
      entityId: parsedId.data,
      details: { name: parsed.data.name, monthlyPrice: parsed.data.monthlyPrice },
    });
    revalidatePath("/", "layout");
    return { success: true, catalog };
  } catch (error) {
    console.error("Erreur d'enregistrement du pack :", error);
    return { success: false, error: "Impossible d'enregistrer le pack. Réessayez." };
  }
}
