"use client";

import React, { useEffect, useState } from "react";
import { MessageSquare, PhoneCall, X } from "lucide-react";
import { getCommercialDeskData } from "@/actions/commercialDesk";
import {
  CommercialActivityForms,
  type CommercialFormContact,
} from "@/components/production/CommercialActivityForms";

export function RelancesActivityPanel() {
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [prospects, setProspects] = useState<CommercialFormContact[]>([]);
  const [clients, setClients] = useState<CommercialFormContact[]>([]);

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  const openPanel = async () => {
    setOpen(true);
    if (prospects.length > 0 || clients.length > 0) return;
    setLoading(true);
    setError(null);
    try {
      const data = await getCommercialDeskData();
      setProspects(data.prospects);
      setClients(data.clients);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Impossible de charger les contacts.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <>
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={() => void openPanel()}
          className="inline-flex items-center justify-center w-10 h-10 rounded-xl bg-blue-500/15 hover:bg-blue-500/25 text-blue-300 border border-blue-500/40 cursor-pointer"
          title="Programmer un appel ou une relance"
          aria-label="Programmer un appel ou une relance"
        >
          <PhoneCall className="w-5 h-5" />
        </button>
        <button
          type="button"
          onClick={() => void openPanel()}
          className="inline-flex items-center justify-center w-10 h-10 rounded-xl bg-amber-500/15 hover:bg-amber-500/25 text-amber-300 border border-amber-500/40 cursor-pointer"
          title="Ajouter une remarque"
          aria-label="Ajouter une remarque"
        >
          <MessageSquare className="w-5 h-5" />
        </button>
      </div>

      {open && (
        <div className="fixed inset-0 z-[80] flex items-end sm:items-center justify-center p-3 sm:p-6">
          <button
            type="button"
            className="absolute inset-0 bg-black/55"
            aria-label="Fermer la fiche"
            onClick={() => setOpen(false)}
          />
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="relances-activity-title"
            className="relative z-[81] w-full max-w-4xl max-h-[88vh] overflow-y-auto rounded-2xl border border-neutral-700 bg-neutral-950 shadow-2xl p-4 space-y-3"
          >
            <div className="flex items-start justify-between gap-3 sticky top-0 bg-neutral-950 pb-2">
              <div>
                <h2 id="relances-activity-title" className="text-sm font-bold text-neutral-100">
                  Programmer un appel ou une relance
                </h2>
                <p className="text-[11px] text-neutral-400 mt-0.5">
                  L'appel ou la relance apparaît dans le calendrier, les tâches et les relances.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="inline-flex items-center justify-center w-9 h-9 rounded-xl border border-neutral-700 text-neutral-200 hover:bg-neutral-800 cursor-pointer shrink-0"
                aria-label="Fermer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            {loading ? (
              <p className="text-xs text-neutral-400">Chargement des contacts…</p>
            ) : error ? (
              <p className="text-xs text-rose-300">{error}</p>
            ) : (
              <CommercialActivityForms prospects={prospects} clients={clients} compact />
            )}
          </div>
        </div>
      )}
    </>
  );
}
