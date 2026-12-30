"use client";

import React, { forwardRef, useEffect, useImperativeHandle, useRef, useState } from "react";
import { MessageSquare, X } from "lucide-react";
import { RemarkHistory, RemarkHistoryHandle } from "@/components/common/RemarkHistory";

interface RemarksSidebarProps {
  open: boolean;
  recordName: string;
  value: string | null | undefined;
  prospectId?: string | null;
  placement?: "overlay" | "inline";
  overlayBelowHeader?: boolean;
  onClose: () => void;
  onSave: (next: string) => Promise<void> | void;
}

export interface RemarksSidebarHandle {
  commitDraft: () => string;
}

export const RemarksSidebar = forwardRef<RemarksSidebarHandle, RemarksSidebarProps>(function RemarksSidebar({
  open,
  recordName,
  value,
  prospectId,
  placement = "overlay",
  overlayBelowHeader = false,
  onClose,
  onSave,
}: RemarksSidebarProps, ref) {
  const remarkRef = useRef<RemarkHistoryHandle>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useImperativeHandle(ref, () => ({
    commitDraft: () => remarkRef.current?.commitDraft() || value || "",
  }), [value]);

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;

  const persist = async (next: string) => {
    setSaving(true);
    setError(null);
    try {
      await onSave(next);
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : "Impossible d'enregistrer la remarque.";
      setError(message);
    } finally {
      setSaving(false);
    }
  };

  const closeSidebar = () => {
    remarkRef.current?.commitDraft();
    onClose();
  };

  return (
    <aside
      className={
        placement === "inline"
          ? "remarks-sidebar remarks-sidebar-inline sticky top-4 flex h-[calc(100dvh-7rem)] w-full flex-col rounded-3xl border border-neutral-800 bg-neutral-950 shadow-xl"
          : overlayBelowHeader
            ? "remarks-sidebar fixed top-16 right-0 z-[80] flex h-[calc(100dvh-4rem)] w-full max-w-[380px] flex-col border-l border-neutral-800 bg-neutral-950 shadow-2xl"
            : "remarks-sidebar fixed top-0 right-0 z-[80] flex h-dvh w-full max-w-[380px] flex-col border-l border-neutral-800 bg-neutral-950 shadow-2xl"
      }
      aria-label={`Remarques de ${recordName}`}
    >
      <div className="flex items-start justify-between gap-3 border-b border-neutral-800 px-4 py-4">
        <div className="min-w-0">
          <p className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-amber-300">
            <MessageSquare className="h-3.5 w-3.5" />
            Remarques
          </p>
          <h2 className="mt-1 break-words text-sm font-bold text-neutral-100">{recordName}</h2>
        </div>
        <button
          type="button"
          onClick={closeSidebar}
          aria-label="Fermer les remarques"
          className="rounded-xl p-1.5 text-neutral-400 transition-colors hover:bg-neutral-800 hover:text-neutral-100"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4">
        <RemarkHistory
          ref={remarkRef}
          value={value}
          prospectId={prospectId}
          onChange={(next) => {
            void persist(next);
          }}
          placeholder="Écrire une remarque..."
          addLabel="Ajouter la remarque"
          maxHeightClass={placement === "inline" ? "max-h-[calc(100dvh-280px)]" : "max-h-[calc(100dvh-220px)]"}
        />
        {saving && <p className="mt-3 text-[11px] text-neutral-400">Enregistrement...</p>}
        {error && <p className="mt-3 text-[11px] text-rose-400">{error}</p>}
      </div>
    </aside>
  );
});
