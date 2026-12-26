"use client";

import React, { useRef, useState } from "react";
import { Trash2 } from "lucide-react";
import { deleteCalendarTaskAction } from "@/actions/calendarTasks";

export function DeleteCalendarTask({
  taskId,
  title,
  disabled = false,
  onDeleted,
  onDeletingChange,
}: {
  taskId: string;
  title: string;
  disabled?: boolean;
  onDeleted: () => void;
  onDeletingChange?: (deleting: boolean) => void;
}) {
  const [confirming, setConfirming] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inFlight = useRef(false);

  const remove = async () => {
    if (inFlight.current || disabled) return;
    inFlight.current = true;
    setDeleting(true);
    onDeletingChange?.(true);
    setError(null);
    try {
      const result = await deleteCalendarTaskAction(taskId);
      if (!result.success) {
        setError(result.error);
        inFlight.current = false;
        setDeleting(false);
        onDeletingChange?.(false);
        return;
      }
      onDeleted();
    } catch {
      setError("Impossible de supprimer la tâche.");
      inFlight.current = false;
      setDeleting(false);
      onDeletingChange?.(false);
    }
  };

  if (!confirming) {
    return (
      <button
        type="button"
        disabled={disabled}
        onClick={() => setConfirming(true)}
        className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold border border-rose-500/40 bg-rose-500/10 text-rose-400 hover:bg-rose-500/20 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
      >
        <Trash2 className="w-3.5 h-3.5" />
        Supprimer
      </button>
    );
  }

  return (
    <div
      role="group"
      aria-label="Confirmer la suppression de la tâche"
      className="w-full space-y-3 p-3 rounded-xl border border-rose-500/40 bg-rose-500/10"
    >
      <p className="text-xs text-neutral-100 break-words">
        Supprimer définitivement la tâche « <strong>{title}</strong> » ? Elle sera retirée du calendrier et de la production pour tous les collaborateurs.
      </p>
      {error && <p role="alert" className="text-xs text-rose-400">{error}</p>}
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          disabled={deleting || disabled}
          onClick={remove}
          className="px-3 py-2 rounded-xl text-xs font-semibold bg-rose-600 text-white hover:bg-rose-500 cursor-pointer disabled:opacity-50"
        >
          {deleting ? "Suppression..." : "Confirmer la suppression"}
        </button>
        <button
          type="button"
          disabled={deleting}
          onClick={() => {
            setConfirming(false);
            setError(null);
          }}
          className="px-3 py-2 rounded-xl text-xs font-semibold border border-neutral-700 bg-neutral-900 text-neutral-200 hover:border-neutral-500 cursor-pointer disabled:opacity-50"
        >
          Annuler
        </button>
      </div>
    </div>
  );
}
