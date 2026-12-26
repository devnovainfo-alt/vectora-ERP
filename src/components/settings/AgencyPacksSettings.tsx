"use client";

import React, { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Check, Globe, Package, Plus, Save, Trash2 } from "lucide-react";
import { getPackCatalogAction, savePackAction } from "@/actions/packs";
import { usePacks } from "@/components/common/PacksProvider";
import { OFFER_DETAILS } from "@/lib/constants";
import { PACK_IDS, formatPackPrice, packFeatures, type PackCatalog, type PackConfig, type PackId } from "@/lib/packs";

const inputClass =
  "w-full bg-neutral-950 border border-neutral-800 rounded-xl px-3 py-2 text-sm text-neutral-200 outline-none focus:border-indigo-500";
const labelClass = "block text-xs font-semibold text-neutral-400 mb-1.5";

export function AgencyPacksSettings() {
  const router = useRouter();
  const { catalog, setCatalog } = usePacks();
  const [selected, setSelected] = useState<PackId>("STARTER");
  const [saved, setSaved] = useState<PackCatalog | null>(catalog);
  const [drafts, setDrafts] = useState<PackCatalog | null>(catalog ? structuredClone(catalog) : null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [loadError, setLoadError] = useState("");

  useEffect(() => {
    if (catalog) return;
    let cancelled = false;
    getPackCatalogAction()
      .then((data) => {
        if (cancelled) return;
        setSaved(data);
        setDrafts(structuredClone(data));
        setCatalog(data);
      })
      .catch(() => {
        if (!cancelled) setLoadError("Impossible de charger les packs. Rechargez la page.");
      });
    return () => {
      cancelled = true;
    };
    // Load only when the settings are rendered outside the shared provider.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (!drafts || !saved) {
    return (
      <section className="bg-neutral-900/70 border border-neutral-800 rounded-2xl p-6 text-sm text-neutral-400">
        {loadError || "Chargement des packs..."}
      </section>
    );
  }

  const pack = drafts[selected];
  const dirty = (id: PackId) => JSON.stringify(drafts[id]) !== JSON.stringify(saved[id]);

  function update<K extends keyof PackConfig>(key: K, value: PackConfig[K]) {
    setDrafts((prev) => prev && { ...prev, [selected]: { ...prev[selected], [key]: value } });
    setError("");
    setSuccess("");
  }

  function numberField(
    key: "monthlyPrice" | "websiteOptionPrice" | "maquettes" | "reels" | "carousels" | "voiceOver",
    label: string,
    integer = false
  ) {
    const value = pack[key];
    return (
      <label className="block">
        <span className={labelClass}>{label}</span>
        <input
          type="number"
          required
          min={0}
          max={integer ? 100 : 100000000}
          step={integer ? 1 : "any"}
          value={Number.isNaN(value) ? "" : value}
          onChange={(e) => update(key, e.target.value === "" ? Number.NaN : Number(e.target.value))}
          className={inputClass}
        />
      </label>
    );
  }

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!drafts) return;
    const id = selected;
    const current = drafts[id];
    const cleaned: PackConfig = {
      ...current,
      name: current.name.trim(),
      extraFeatures: current.extraFeatures.map((f) => f.trim()).filter(Boolean),
    };
    setSaving(true);
    setError("");
    setSuccess("");
    try {
      const result = await savePackAction(id, cleaned);
      if (!result.success) {
        setError(result.error);
        return;
      }
      setSaved(result.catalog);
      setDrafts((prev) => prev && { ...prev, [id]: structuredClone(result.catalog[id]) });
      setCatalog(result.catalog);
      setSuccess(`${result.catalog[id].name} enregistré avec succès.`);
      router.refresh();
    } catch {
      setError("Impossible d'enregistrer le pack. Vérifiez les champs et réessayez.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <section id="packs-agence" className="bg-neutral-900/70 border border-neutral-800 rounded-2xl p-4 sm:p-6 space-y-5">
      <div>
        <h3 className="font-bold text-neutral-100 text-base flex items-center gap-2">
          <Package className="w-5 h-5 text-indigo-400" />
          Packs de l&apos;agence
        </h3>
        <p className="text-xs text-neutral-400 mt-2 leading-relaxed">
          Modifiez les prix et les prestations proposés dans le CRM. Les montants des contrats clients existants sont conservés.
        </p>
      </div>

      {loadError && <p role="alert" className="text-xs text-rose-400">{loadError}</p>}

      <div className="flex flex-wrap gap-2" role="tablist" aria-label="Packs de l'agence">
        {PACK_IDS.map((id) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={selected === id}
            disabled={saving}
            onClick={() => {
              setSelected(id);
              setError("");
              setSuccess("");
            }}
            className={`px-3.5 py-2 rounded-xl border text-xs font-semibold transition cursor-pointer ${
              selected === id
                ? "bg-indigo-600 border-indigo-600 text-white"
                : "bg-neutral-950 border-neutral-800 text-neutral-300 hover:border-indigo-500/50"
            }`}
          >
            {saved[id].name || OFFER_DETAILS[id].name}
            {dirty(id) ? " •" : ""}
          </button>
        ))}
      </div>

      <form onSubmit={save} role="tabpanel">
        <fieldset disabled={saving} className="space-y-5 min-w-0">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <label className="block">
              <span className={labelClass}>Nom du pack</span>
              <input required maxLength={80} value={pack.name} onChange={(e) => update("name", e.target.value)} className={inputClass} />
            </label>
            <label className="block">
              <span className={labelClass}>Sous-titre</span>
              <input maxLength={160} value={pack.tagline} onChange={(e) => update("tagline", e.target.value)} className={inputClass} />
            </label>
            {numberField("monthlyPrice", selected === "CUSTOM" ? "Prix mensuel (DA, 0 = sur mesure)" : "Prix mensuel (DA)")}
            <label className="block">
              <span className={labelClass}>Objectif de vues</span>
              <input maxLength={80} value={pack.views} onChange={(e) => update("views", e.target.value)} className={inputClass} />
            </label>
            <label className="block">
              <span className={labelClass}>Site web</span>
              <select
                value={pack.website}
                onChange={(e) => update("website", e.target.value as PackConfig["website"])}
                className={inputClass}
              >
                <option value="INCLUDED">Inclus dans le pack</option>
                <option value="OPTIONAL">Disponible en option</option>
                <option value="NONE">Non inclus</option>
              </select>
            </label>
            {pack.website === "OPTIONAL" && numberField("websiteOptionPrice", "Prix de l'option site web (DA / mois)")}
          </div>

          <label className="flex items-center gap-2 text-xs text-neutral-200 cursor-pointer">
            <input type="checkbox" checked={pack.popular} onChange={(e) => update("popular", e.target.checked)} />
            Afficher le badge « Populaire »
          </label>

          <div className="border-t border-neutral-800 pt-4">
            <h4 className="text-sm font-semibold text-neutral-100 mb-3">Production mensuelle</h4>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              {numberField("maquettes", "Maquettes", true)}
              {numberField("reels", "Vidéos Reels", true)}
              {numberField("voiceOver", "Voix off", true)}
              {numberField("carousels", "Carrousels", true)}
            </div>
          </div>

          <div className="border-t border-neutral-800 pt-4 space-y-2">
            <h4 className="text-sm font-semibold text-neutral-100">
              {selected === "CUSTOM" ? "Prestations affichées" : "Autres prestations"}
            </h4>
            {pack.extraFeatures.map((feature, index) => (
              <div key={index} className="flex items-center gap-2">
                <input
                  aria-label={`Prestation ${index + 1}`}
                  maxLength={300}
                  value={feature}
                  onChange={(e) =>
                    update("extraFeatures", pack.extraFeatures.map((f, i) => (i === index ? e.target.value : f)))
                  }
                  className={inputClass}
                />
                <button
                  type="button"
                  aria-label={`Supprimer la prestation ${index + 1}`}
                  title="Supprimer la prestation"
                  onClick={() => update("extraFeatures", pack.extraFeatures.filter((_, i) => i !== index))}
                  className="p-2 rounded-lg text-neutral-400 hover:text-rose-400 hover:bg-rose-500/10 cursor-pointer"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            ))}
            <button
              type="button"
              disabled={pack.extraFeatures.length >= 50}
              onClick={() => update("extraFeatures", [...pack.extraFeatures, ""])}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-neutral-800 text-xs font-semibold text-neutral-200 hover:border-indigo-500 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              Ajouter une prestation
            </button>
          </div>

          <div className="rounded-xl border border-neutral-800 bg-neutral-950/60 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
              <div>
                <p className="text-[10px] uppercase font-bold text-indigo-400">{pack.tagline}</p>
                <p className="font-bold text-neutral-100">{pack.name}</p>
              </div>
              <div className="text-right">
                <p className="font-bold text-neutral-100">
                  {selected === "CUSTOM" && !pack.monthlyPrice
                    ? "Sur mesure"
                    : `${Number.isNaN(pack.monthlyPrice) ? "—" : formatPackPrice(pack.monthlyPrice)} DA / mois`}
                </p>
                <p className="text-xs text-neutral-400">{pack.views}</p>
              </div>
            </div>
            {pack.website === "INCLUDED" && (
              <p className="flex items-center gap-2 text-xs text-emerald-400 mb-2">
                <Globe className="w-3.5 h-3.5" /> Site web professionnel inclus
              </p>
            )}
            <ul className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
              {packFeatures(selected, pack).filter(Boolean).map((f, i) => (
                <li key={i} className="flex items-start gap-1.5 text-xs text-neutral-300 break-words">
                  <Check className="w-3.5 h-3.5 text-cyan-400 shrink-0 mt-0.5" />
                  {f}
                </li>
              ))}
            </ul>
          </div>

          {error && <p role="alert" className="text-xs text-rose-400">{error}</p>}
          <div className="flex flex-wrap items-center justify-end gap-3">
            {success && <p role="status" className="text-xs font-semibold text-emerald-400 mr-auto">{success}</p>}
            <button
              type="button"
              disabled={!dirty(selected)}
              onClick={() => {
                setDrafts((prev) => prev && { ...prev, [selected]: structuredClone(saved[selected]) });
                setError("");
                setSuccess("");
              }}
              className="px-4 py-2 rounded-xl border border-neutral-800 text-sm text-neutral-300 disabled:opacity-40 cursor-pointer"
            >
              Annuler
            </button>
            <button
              type="submit"
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-sm font-semibold transition disabled:opacity-60 cursor-pointer"
            >
              <Save className="w-4 h-4" />
              {saving ? "Enregistrement..." : "Enregistrer le pack"}
            </button>
          </div>
        </fieldset>
      </form>
    </section>
  );
}
