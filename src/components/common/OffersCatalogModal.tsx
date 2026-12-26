"use client";

import React, { useState } from "react";
import { createPortal } from "react-dom";
import { useRouter } from "next/navigation";
import { ArrowRight, Check, Globe, Sparkles, Zap } from "lucide-react";
import type { OfferType } from "@prisma/client";
import { OFFER_DETAILS } from "@/lib/constants";
import { usePacks } from "@/components/common/PacksProvider";
import { Modal } from "@/components/ui/Modal";
import { Button } from "@/components/ui/Button";

interface OffersCatalogModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSelect?: (offer: OfferType, withWebsite?: boolean) => void;
  onCustom?: () => void;
}

export function OffersCatalogModal({ isOpen, onClose, onSelect, onCustom }: OffersCatalogModalProps) {
  usePacks();
  return (
      <Modal
        isOpen={isOpen}
        onClose={onClose}
        title="Grille Officielle des Offres & Forfaits Marketing"
        description={`Packs principaux Vectora Digital (${OFFER_DETAILS.STARTER.badgeName}, ${OFFER_DETAILS.SILVER.badgeName}, ${OFFER_DETAILS.GOLD.badgeName}) et prestations sur mesure`}
        maxWidth="5xl"
      >
        <div className="space-y-6">
          {/* Top highlight banner */}
          <div className="p-3.5 modal-offers-banner bg-gradient-to-r from-neutral-950 via-neutral-900 to-neutral-950 border border-neutral-800 rounded-2xl flex flex-wrap items-center justify-between gap-3 text-xs">
            <div className="flex items-center gap-2.5">
              <div className="p-2 rounded-xl bg-amber-500/10 text-amber-400 border border-amber-500/20">
                <Sparkles className="w-4 h-4" />
              </div>
              <div>
                <p className="font-bold text-neutral-200">
                  Formules d'accompagnement digital clé en main
                </p>
                <p className="text-[11px] text-neutral-400">
                  Chaque pack inclut production graphique, vidéo, référencement et objectifs de visibilité réels garantis.
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <span className="px-2.5 py-1 rounded-lg bg-neutral-800/80 text-neutral-300 text-[11px] font-medium border border-neutral-700/60">
                Contrats 6 ou 12 mois
              </span>
            </div>
          </div>

          {/* Main pack cards */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-5 items-stretch pt-2">
            {(["STARTER", "SILVER", "GOLD"] as const).map((key) => {
              const pack = OFFER_DETAILS[key];
              const lower = key.toLowerCase();
              return (
                <div
                  key={key}
                  data-pack={key}
                  className={`p-5 rounded-2xl modal-offers-${lower} bg-neutral-900/90 border transition-all shadow-xl flex flex-col justify-between relative ${pack.popular ? "border-indigo-500 ring-1 ring-indigo-500/40" : "border-neutral-800"}`}
                >
                  {pack.popular && (
                    <div className="absolute -top-3 left-1/2 -translate-x-1/2">
                      <span className="px-3 py-0.5 rounded-full text-[10px] font-black tracking-wider bg-gradient-to-r from-blue-600 to-violet-600 text-white uppercase shadow-lg flex items-center gap-1 whitespace-nowrap">
                        <Sparkles className="w-3 h-3" />
                        <span>Populaire</span>
                      </span>
                    </div>
                  )}
                  <div className="space-y-4">
                    <div>
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[10px] font-bold uppercase tracking-wider text-blue-400">{pack.tagline}</span>
                        {pack.views && (
                          <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-blue-500/10 text-blue-400 border border-blue-500/30 whitespace-nowrap">
                            {pack.views}
                          </span>
                        )}
                      </div>
                      <h3 className="text-lg font-bold text-neutral-100 mt-1">{pack.badgeName}</h3>
                    </div>
                    <div className="flex items-baseline gap-1.5">
                      <span className={`text-3xl font-black text-white modal-offers-price-${lower} tracking-tight whitespace-nowrap`}>
                        {pack.monthlyPrice.toLocaleString("fr-FR")}
                      </span>
                      <span className="text-xs font-semibold text-neutral-400 whitespace-nowrap">DA / mois</span>
                    </div>
                    {pack.hasWebsiteIncluded && (
                      <div className="p-2.5 rounded-xl bg-emerald-500/10 border border-emerald-500/25 flex items-center gap-1.5 text-xs font-bold text-emerald-400">
                        <Globe className="w-3.5 h-3.5 shrink-0" />
                        <span>Site web professionnel inclus</span>
                      </div>
                    )}
                    {pack.canAddWebsiteOption && (
                      <div className={`p-2.5 rounded-xl modal-offers-box-${lower} bg-neutral-800/50 border border-neutral-700/60 flex items-center justify-between gap-2 text-xs text-neutral-300`}>
                        <span className="flex items-center gap-1.5"><Globe className="w-3.5 h-3.5 shrink-0" />Option Site Vitrine</span>
                        <span className="font-semibold whitespace-nowrap">+{pack.websiteOptionPrice.toLocaleString("fr-FR")} DA / mois</span>
                      </div>
                    )}
                    <ul className="space-y-2 pt-3 border-t border-neutral-800 text-xs text-neutral-200">
                      {pack.features.map((feature, index) => (
                        <li key={index} className="flex items-start gap-2.5">
                          <Check className="w-4 h-4 text-cyan-400 shrink-0 mt-0.5" />
                          <span>{feature}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                  {onSelect && (
                  <div className="pt-5 mt-4 border-t border-neutral-800 space-y-1.5">
                    <button
                      type="button"
                      onClick={() => onSelect?.(key, pack.hasWebsiteIncluded)}
                      className="w-full py-2.5 px-3 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-bold transition-all flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <span>Choisir {pack.name}</span>
                      <ArrowRight className="w-3.5 h-3.5" />
                    </button>
                    {pack.canAddWebsiteOption && (
                      <button
                        type="button"
                        onClick={() => onSelect?.(key, true)}
                        className="w-full py-1.5 px-2.5 rounded-lg bg-neutral-800/60 hover:bg-neutral-800 text-neutral-200 text-[11px] font-semibold transition-colors flex items-center justify-center gap-1 border border-neutral-700 cursor-pointer"
                      >
                        <Globe className="w-3 h-3" />
                        <span>Avec Site Vitrine : {(pack.monthlyPrice + pack.websiteOptionPrice).toLocaleString("fr-FR")} DA</span>
                      </button>
                    )}
                  </div>
                  )}
                </div>
              );
            })}
          </div>

          {/* 4. OFFRES PERSONNALISÉES (Bannière Basse) */}
          <div className="p-4 modal-offers-custom bg-gradient-to-r from-purple-950/40 via-neutral-900 to-indigo-950/40 border border-purple-500/30 rounded-2xl flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
            <div className="space-y-1">
              <div className="flex items-center gap-2">
                <span className="px-2.5 py-0.5 rounded-md text-[11px] font-black bg-purple-500/25 text-purple-300 border border-purple-500/40 uppercase tracking-wide flex items-center gap-1">
                  <Zap className="w-3 h-3 text-purple-400" />
                  <span>Offres Personnalisées</span>
                </span>
                <span className="text-xs font-bold text-neutral-100">
                  Prestations sur Mesure & Devis Libre
                </span>
              </div>
              <p className="text-xs text-neutral-400 max-w-2xl leading-relaxed">
                Pour les clients aux besoins spécifiques hors grille : volume personnalisé de Reels/carrousels, campagnes Meta Ads / Google Ads avec budgets dédiés, ou création de plateformes web complexes sur devis.
              </p>
            </div>

            {onCustom && (
              <button
                type="button"
                onClick={onCustom}
                className="px-4 py-2.5 bg-gradient-to-r from-purple-600 to-indigo-600 hover:from-purple-500 hover:to-indigo-500 text-white rounded-xl text-xs font-bold shrink-0 cursor-pointer transition-all shadow-lg shadow-purple-600/25 flex items-center gap-1.5"
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span>Créer un contrat sur mesure</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          {/* Footer close */}
          <div className="flex justify-end pt-2 border-t border-neutral-800">
            <Button variant="outline" onClick={onClose}>
              Fermer la grille
            </Button>
          </div>
        </div>
      </Modal>
  );
}

const DashboardOffersContext = React.createContext(false);

export function DashboardOffersProvider({
  canCreateClient,
  children,
}: {
  canCreateClient: boolean;
  children: React.ReactNode;
}) {
  return (
    <DashboardOffersContext.Provider value={canCreateClient}>
      {children}
    </DashboardOffersContext.Provider>
  );
}

export function DashboardOffersButton() {
  const canCreateClient = React.useContext(DashboardOffersContext);
  const [open, setOpen] = useState(false);
  const router = useRouter();

  const navigate = (offer: OfferType, withWebsite = false) => {
    setOpen(false);
    router.push(`/clients?offer=${offer}${withWebsite ? "&website=1" : ""}`);
  };

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-haspopup="dialog"
        className="inline-flex items-center gap-1.5 px-2.5 py-1 bg-amber-500/10 hover:bg-amber-500/20 text-neutral-100 border border-amber-500/40 rounded-lg text-xs font-semibold transition-colors shadow-xs cursor-pointer hover:border-amber-500/70"
      >
        <Sparkles className="w-3.5 h-3.5 text-amber-400 shrink-0" />
        <span>Grille des Offres &amp; Tarifs</span>
      </button>
      {open && createPortal(
        <OffersCatalogModal
          isOpen={open}
          onClose={() => setOpen(false)}
          onSelect={canCreateClient ? navigate : undefined}
          onCustom={canCreateClient ? () => navigate("CUSTOM") : undefined}
        />,
        document.body
      )}
    </>
  );
}
