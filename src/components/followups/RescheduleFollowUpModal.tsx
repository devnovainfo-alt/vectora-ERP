"use client";

import React, { useState } from "react";
import { Modal } from "@/components/ui/Modal";
import { Input } from "@/components/ui/Input";
import { Button } from "@/components/ui/Button";
import { WhatsAppIcon } from "@/components/common/WhatsAppIcon";
import { formatDate, toLocalDateString, buildWhatsAppUrl } from "@/lib/utils";
import { AlertTriangle, Clock, Sparkles } from "lucide-react";

export interface RescheduleFollowUpTarget {
  prospectId: string;
  followUpId?: string | null;
  companyName: string;
  contactName?: string | null;
  phone?: string | null;
  existingNotes?: string | null;
  followUpNotes?: string | null;
  initialScheduledAt?: Date | string | null;
}

interface RescheduleFollowUpModalProps {
  isOpen: boolean;
  target: RescheduleFollowUpTarget | null;
  onClose: () => void;
  onConfirm: (payload: {
    target: RescheduleFollowUpTarget;
    scheduledAt: string;
    notes: string;
  }) => Promise<void>;
}

const QUICK_OFFSETS = [
  { label: "Demain", days: 1, tag: "+1j" },
  { label: "+3 jours", days: 3, tag: "+3j" },
  { label: "+7 jours", days: 7, tag: "+7j" },
  { label: "+15 jours", days: 15, tag: "+15j" },
];

function computeInitialFormState(target: RescheduleFollowUpTarget) {
  const currentNow = new Date();
  const itemDate = target.initialScheduledAt ? new Date(target.initialScheduledAt) : null;
  const isFuture = itemDate !== null && !isNaN(itemDate.getTime()) && itemDate > currentNow;
  const defaultBase: "today" | "initial" = isFuture ? "initial" : "today";

  const baseDate = defaultBase === "initial" && itemDate ? itemDate : currentNow;
  const nextDay = new Date(baseDate);
  nextDay.setDate(nextDay.getDate() + 1);

  return {
    base: defaultBase,
    date: toLocalDateString(nextDay),
    notes:
      target.followUpNotes ||
      target.existingNotes ||
      `Relance reportée au ${formatDate(nextDay)} (+1j)`,
  };
}

function RescheduleFollowUpForm({
  target,
  onClose,
  onConfirm,
}: {
  target: RescheduleFollowUpTarget;
  onClose: () => void;
  onConfirm: RescheduleFollowUpModalProps["onConfirm"];
}) {
  const [initial] = useState(() => computeInitialFormState(target));
  const [rescheduleDate, setRescheduleDate] = useState(initial.date);
  const [rescheduleNotes, setRescheduleNotes] = useState(initial.notes);
  const [rescheduleBase, setRescheduleBase] = useState<"today" | "initial">(initial.base);
  const [modalError, setModalError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const now = new Date();

  const getBaseDate = (baseChoice: "today" | "initial") => {
    if (baseChoice === "initial" && target.initialScheduledAt) {
      const dInit = new Date(target.initialScheduledAt);
      if (!isNaN(dInit.getTime())) {
        return dInit;
      }
    }
    return new Date();
  };

  const executeConfirm = async (dateStr: string, notesStr: string) => {
    if (!dateStr) return;
    setIsSubmitting(true);
    setModalError(null);
    try {
      await onConfirm({
        target,
        scheduledAt: dateStr,
        notes: notesStr,
      });
      onClose();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Erreur lors du report de la relance.";
      setModalError(msg);
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleQuickAddDays = (days: number, executeNow = false) => {
    const baseDate = getBaseDate(rescheduleBase);
    const targetDate = new Date(baseDate);
    targetDate.setDate(targetDate.getDate() + days);
    const dateStr = toLocalDateString(targetDate);
    setRescheduleDate(dateStr);

    const label = days === 1 ? "Demain (+1j)" : `+${days} jours`;
    const newNote = `Relance reportée de ${days} jour${days > 1 ? "s" : ""} au ${formatDate(targetDate)} (${label})`;
    setRescheduleNotes(newNote);

    if (executeNow) {
      executeConfirm(dateStr, newNote);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!rescheduleDate) return;
    await executeConfirm(rescheduleDate, rescheduleNotes);
  };

  const initialDate = target.initialScheduledAt ? new Date(target.initialScheduledAt) : null;
  const hasValidInitialDate = initialDate !== null && !isNaN(initialDate.getTime());
  const isInitialOverdue = hasValidInitialDate && initialDate < now;

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      {/* Prospect Info Card */}
      <div className="p-3 bg-neutral-950/80 border border-neutral-800 rounded-xl space-y-1.5 text-xs">
        <div className="flex items-center justify-between gap-2">
          <span className="text-neutral-400">Entreprise :</span>
          <span className="font-bold text-neutral-100 text-right">{target.companyName}</span>
        </div>
        {target.phone && (
          <div className="flex items-center justify-between gap-2">
            <span className="text-neutral-400">Téléphone :</span>
            <div className="flex items-center gap-2">
              <span className="font-mono text-emerald-400">{target.phone}</span>
              <a
                href={buildWhatsAppUrl(target.phone, target.companyName, target.contactName)}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center justify-center w-5 h-5 rounded-md bg-emerald-500/15 hover:bg-[#25D366] text-[#25D366] hover:text-white border border-emerald-500/30 transition-all cursor-pointer"
                title="Ouvrir WhatsApp"
              >
                <WhatsAppIcon className="w-3 h-3" />
              </a>
            </div>
          </div>
        )}
        {target.existingNotes && (
          <div className="flex items-start justify-between gap-2 pt-1 border-t border-neutral-900">
            <span className="text-neutral-400 shrink-0">Remarque existante :</span>
            <span className="text-amber-300 font-medium text-right">{target.existingNotes}</span>
          </div>
        )}
        <div className="flex items-center justify-between gap-2">
          <span className="text-neutral-400">Date initiale :</span>
          <div className="flex items-center gap-1.5">
            {hasValidInitialDate ? (
              <>
                <span className="text-neutral-200 font-semibold">{formatDate(initialDate)}</span>
                {isInitialOverdue ? (
                  <span className="px-1.5 py-0.2 rounded text-[10px] font-bold bg-rose-500/20 text-rose-400 border border-rose-500/30">
                    Échue
                  </span>
                ) : (
                  <span className="px-1.5 py-0.2 rounded text-[10px] font-bold bg-blue-500/20 text-blue-400 border border-blue-500/30">
                    À venir
                  </span>
                )}
              </>
            ) : (
              <span className="px-1.5 py-0.2 rounded text-[10px] font-bold bg-amber-500/15 text-amber-300 border border-amber-500/30">
                Nouvelle relance
              </span>
            )}
          </div>
        </div>
      </div>

      {/* Error in modal if any */}
      {modalError && (
        <div className="p-2.5 rounded-xl bg-rose-500/20 border border-rose-500/40 text-rose-300 text-xs font-semibold flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0 text-rose-400" />
          <span>{modalError}</span>
        </div>
      )}

      {/* Raccourcis rapides */}
      <div className="space-y-2">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1">
          <label className="text-xs font-bold text-neutral-200 flex items-center gap-1.5">
            <Sparkles className="w-3.5 h-3.5 text-amber-400" />
            <span>Raccourcis rapides d&apos;échéance :</span>
          </label>

          {/* Sélecteur de base de calcul */}
          <div className="flex items-center bg-neutral-900 border border-neutral-800 rounded-lg p-0.5 text-[10px] self-start sm:self-auto">
            <button
              type="button"
              onClick={() => setRescheduleBase("today")}
              className={`px-2 py-0.5 rounded-md font-medium transition-all cursor-pointer ${
                rescheduleBase === "today"
                  ? "bg-amber-500 text-neutral-950 font-bold shadow-xs"
                  : "text-neutral-400 hover:text-neutral-200"
              }`}
            >
              Depuis Aujourd&apos;hui ({formatDate(now)})
            </button>
            {hasValidInitialDate && (
              <button
                type="button"
                onClick={() => setRescheduleBase("initial")}
                className={`px-2 py-0.5 rounded-md font-medium transition-all cursor-pointer ${
                  rescheduleBase === "initial"
                    ? "bg-amber-500 text-neutral-950 font-bold shadow-xs"
                    : "text-neutral-400 hover:text-neutral-200"
                }`}
              >
                Depuis Date Initiale ({formatDate(initialDate)})
              </button>
            )}
          </div>
        </div>

        {/* Context notification */}
        {isInitialOverdue && rescheduleBase === "today" && (
          <div className="px-2.5 py-1 rounded-lg bg-blue-950/30 border border-blue-500/30 text-[11px] text-blue-300 flex items-center gap-1.5">
            <Clock className="w-3 h-3 text-blue-400 shrink-0" />
            <span>
              La date initiale ({formatDate(initialDate)}) étant déjà passée, les délais ci-dessous sont calculés à partir{" "}
              <strong>d&apos;aujourd&apos;hui ({formatDate(now)})</strong>.
            </span>
          </div>
        )}

        {/* Grille des 4 raccourcis */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
          {QUICK_OFFSETS.map((s) => {
            const base = getBaseDate(rescheduleBase);
            const quickTarget = new Date(base);
            quickTarget.setDate(quickTarget.getDate() + s.days);
            const sDateStr = toLocalDateString(quickTarget);
            const isSelected = rescheduleDate === sDateStr;

            return (
              <div
                key={s.days}
                onClick={() => handleQuickAddDays(s.days)}
                className={`p-2.5 rounded-xl border transition-all cursor-pointer flex flex-col justify-between ${
                  isSelected
                    ? "bg-amber-500/15 border-amber-500 ring-2 ring-amber-500/40 shadow-md shadow-amber-500/10"
                    : "bg-neutral-900/80 border-neutral-800 hover:border-neutral-700 hover:bg-neutral-850"
                }`}
              >
                <div className="flex items-center justify-between">
                  <span className={`text-xs font-bold ${isSelected ? "text-amber-300" : "text-neutral-200"}`}>
                    {s.label}
                  </span>
                  {isSelected ? (
                    <span className="w-3.5 h-3.5 rounded-full bg-amber-500 text-neutral-950 flex items-center justify-center text-[10px] font-extrabold">
                      ✓
                    </span>
                  ) : (
                    <span className="text-[10px] font-mono text-neutral-500 font-semibold">{s.tag}</span>
                  )}
                </div>

                <div className="mt-2 pt-1.5 border-t border-neutral-800/80 flex items-center justify-between gap-1">
                  <span
                    className={`text-[11px] font-mono font-semibold truncate ${
                      isSelected ? "text-amber-400 font-bold" : "text-neutral-400"
                    }`}
                  >
                    {formatDate(quickTarget)}
                  </span>
                  <button
                    type="button"
                    disabled={isSubmitting}
                    onClick={(e) => {
                      e.stopPropagation();
                      handleQuickAddDays(s.days, true);
                    }}
                    className="px-1.5 py-0.5 rounded text-[9px] font-bold bg-amber-500/20 hover:bg-amber-500 hover:text-neutral-950 text-amber-300 border border-amber-500/30 transition-colors shrink-0 cursor-pointer"
                    title="Appliquer et reporter immédiatement en 1 clic"
                  >
                    ⚡ 1-clic
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Date Input */}
      <div className="space-y-1.5">
        <div className="flex items-center justify-between">
          <label className="text-xs font-medium text-neutral-300">
            Nouvelle date de relance * :
          </label>
          {rescheduleDate && (
            <span className="text-[11px] font-mono text-amber-400 font-semibold">
              Échéance : {formatDate(rescheduleDate)}
            </span>
          )}
        </div>
        <Input
          type="date"
          value={rescheduleDate}
          onChange={(e) => {
            setRescheduleDate(e.target.value);
            setRescheduleNotes(`Relance reportée manuellement au ${formatDate(e.target.value)}`);
          }}
          required
        />
      </div>

      {/* Notes / Reason */}
      <div className="space-y-1.5">
        <label className="text-xs font-medium text-neutral-300">Note ou raison du report :</label>
        <textarea
          rows={2}
          value={rescheduleNotes}
          onChange={(e) => setRescheduleNotes(e.target.value)}
          placeholder="ex: Prospect demande d'être rappelé la semaine prochaine..."
          className="w-full p-2.5 text-xs bg-neutral-900 border border-neutral-800 rounded-xl text-neutral-100 placeholder:text-neutral-500 focus:outline-none focus:border-amber-500 transition-colors"
        />
      </div>

      <div className="flex justify-end gap-2 pt-2 border-t border-neutral-800">
        <Button type="button" variant="outline" onClick={onClose}>
          Annuler
        </Button>
        <Button
          type="submit"
          isLoading={isSubmitting}
          className="bg-amber-600 hover:bg-amber-500 text-white font-semibold"
        >
          {rescheduleDate ? `✓ Confirmer le report au ${formatDate(rescheduleDate)}` : "Confirmer le report"}
        </Button>
      </div>
    </form>
  );
}

export function RescheduleFollowUpModal({
  isOpen,
  target,
  onClose,
  onConfirm,
}: RescheduleFollowUpModalProps) {
  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title="Reporter la relance commerciale"
      description={
        target
          ? `Fixez une nouvelle date d'échéance pour ${target.companyName}`
          : "Fixez une nouvelle date d'échéance"
      }
      maxWidth="md"
    >
      {isOpen && target && (
        <RescheduleFollowUpForm
          key={`${target.prospectId}:${target.followUpId || "new"}:${target.initialScheduledAt ? String(target.initialScheduledAt) : "none"}`}
          target={target}
          onClose={onClose}
          onConfirm={onConfirm}
        />
      )}
    </Modal>
  );
}
