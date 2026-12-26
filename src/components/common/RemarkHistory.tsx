"use client";

import React, { forwardRef, useEffect, useImperativeHandle, useMemo, useRef, useState } from "react";
import { Plus, Clock, MessageSquare, PhoneCall } from "lucide-react";
import { addRemarkEntry, commitRemarkDraft, formatRemarkDateTime, parseRemarks, RemarkEntry } from "@/lib/remarks";
import { CALL_RESULTS } from "@/lib/constants";
import { getProspectCallHistoryAction } from "@/actions/calls";

export interface RemarkCallEntry {
  id: string;
  calledAt: string | Date;
  result: string;
  comment: string | null;
  durationSeconds: number | null;
  by?: string | null;
}

interface HistoryItem {
  key: string;
  date: number;
  iso: string | null;
  by?: string | null;
  text: string;
  kind: "remark" | "call";
  label: string;
}

function formatCallDuration(seconds?: number | null): string {
  if (!seconds || seconds <= 0) return "";
  const min = Math.floor(seconds / 60);
  const sec = seconds % 60;
  if (min === 0) return `${sec} s`;
  if (sec === 0) return `${min} min`;
  return `${min} min ${sec} s`;
}

function useProspectCalls(prospectId?: string | null, enabled = true): RemarkCallEntry[] {
  const key = prospectId && enabled ? prospectId : "";
  const [state, setState] = useState<{ key: string; calls: RemarkCallEntry[] }>({
    key: "",
    calls: [],
  });

  useEffect(() => {
    if (!key) return;

    let cancelled = false;
    getProspectCallHistoryAction(key)
      .then((result) => {
        if (!cancelled) setState({ key, calls: result as RemarkCallEntry[] });
      })
      .catch(() => {
        if (!cancelled) setState({ key, calls: [] });
      });

    return () => {
      cancelled = true;
    };
  }, [key]);

  return state.key === key ? state.calls : [];
}

function buildHistory(remarks: RemarkEntry[], calls: RemarkCallEntry[]): HistoryItem[] {
  const remarkItems: HistoryItem[] = remarks.map((entry, idx) => ({
    key: `remark-${entry.t || "legacy"}-${idx}`,
    date: entry.t ? new Date(entry.t).getTime() || 0 : 0,
    iso: entry.t,
    by: entry.by,
    text: entry.text,
    kind: "remark",
    label: "Remarque",
  }));

  const callItems: HistoryItem[] = calls.map((call) => {
    const iso = call.calledAt ? new Date(call.calledAt).toISOString() : null;
    const duration = formatCallDuration(call.durationSeconds);
    const resultLabel = CALL_RESULTS[call.result as keyof typeof CALL_RESULTS]?.label || call.result;
    return {
      key: `call-${call.id}`,
      date: iso ? new Date(iso).getTime() || 0 : 0,
      iso,
      by: call.by,
      text: call.comment?.trim() || "Appel enregistré sans commentaire.",
      kind: "call",
      label: `Appel passé — ${resultLabel}${duration ? ` (${duration})` : ""}`,
    };
  });

  return [...remarkItems, ...callItems].sort((a, b) => b.date - a.date);
}

function HistoryList({
  items,
  maxHeightClass = "max-h-56",
  compact = false,
}: {
  items: HistoryItem[];
  maxHeightClass?: string;
  compact?: boolean;
}) {
  return (
    <div className="space-y-1">
      <div className="flex items-center gap-1.5 text-[10px] font-semibold text-neutral-400 uppercase tracking-wide">
        <Clock className="w-3 h-3" />
        <span>Historique des remarques et appels</span>
        <span className="text-neutral-500 font-normal normal-case">({items.length})</span>
      </div>

      {items.length === 0 ? (
        <div className="p-3 rounded-xl bg-neutral-950/60 border border-neutral-800 text-[11px] text-neutral-500 italic flex items-center gap-2">
          <MessageSquare className="w-3.5 h-3.5 shrink-0" />
          <span>Aucune remarque ni appel pour le moment.</span>
        </div>
      ) : (
        <div className={`space-y-1.5 overflow-y-auto pr-1 ${maxHeightClass}`}>
          {items.map((item) => (
            <div
              key={item.key}
              className={`p-2.5 rounded-xl border ${
                item.kind === "call"
                  ? "bg-sky-500/5 border-sky-500/20"
                  : "bg-neutral-950/70 border-neutral-800"
              }`}
            >
              <div className="flex items-center justify-between gap-2 mb-1">
                <span
                  className={`text-[10px] font-semibold flex items-center gap-1 ${
                    item.kind === "call" ? "text-sky-300/90" : "text-amber-400/90"
                  }`}
                >
                  {item.kind === "call" && <PhoneCall className="w-3 h-3" />}
                  {item.iso ? formatRemarkDateTime(item.iso) : "Remarque (ancienne)"}
                </span>
                {item.by ? (
                  <span className="text-[10px] text-neutral-500 truncate">{item.by}</span>
                ) : null}
              </div>
              <div className="text-[10px] font-semibold text-neutral-400 mb-0.5">{item.label}</div>
              <p className={`${compact ? "text-[10px]" : "text-[11px]"} text-neutral-200 whitespace-pre-wrap leading-relaxed`}>
                {item.text}
              </p>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

interface RemarkHistoryProps {
  value: string | null | undefined;
  onChange: (next: string) => void;
  placeholder?: string;
  addLabel?: string;
  compact?: boolean;
  maxHeightClass?: string;
  showAdd?: boolean;
  prospectId?: string | null;
}

export interface RemarkHistoryHandle {
  commitDraft: () => string;
}

export const RemarkHistory = forwardRef<RemarkHistoryHandle, RemarkHistoryProps>(function RemarkHistory({
  value,
  onChange,
  placeholder = "Ajouter une remarque...",
  addLabel = "Ajouter la remarque",
  compact = false,
  maxHeightClass = "max-h-56",
  showAdd = true,
  prospectId,
}: RemarkHistoryProps, ref) {
  const [draft, setDraft] = useState("");
  const draftRef = useRef(draft);
  const valueRef = useRef(value);
  const onChangeRef = useRef(onChange);
  draftRef.current = draft;
  valueRef.current = value;
  onChangeRef.current = onChange;
  const remarks = useMemo(() => parseRemarks(value), [value]);
  const calls = useProspectCalls(prospectId);
  const items = useMemo(() => buildHistory(remarks, calls), [remarks, calls]);

  const handleAdd = () => {
    const text = draftRef.current.trim();
    if (!text) return;
    const next = addRemarkEntry(valueRef.current, text);
    valueRef.current = next;
    draftRef.current = "";
    onChangeRef.current(next);
    setDraft("");
  };

  useImperativeHandle(ref, () => ({
    commitDraft: () => {
      const currentDraft = draftRef.current;
      const next = commitRemarkDraft(valueRef.current, currentDraft);
      if (currentDraft.trim()) {
        valueRef.current = next;
        draftRef.current = "";
        onChangeRef.current(next);
        setDraft("");
      }
      return next;
    },
  }), []);

  return (
    <div className="space-y-2">
      {showAdd && (
        <div className="space-y-1.5">
          <textarea
            rows={compact ? 2 : 3}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            placeholder={placeholder}
            className="w-full p-2.5 text-xs bg-neutral-900 border border-neutral-800 rounded-xl text-neutral-100 placeholder:text-neutral-500 focus:outline-none focus:border-amber-500 transition-colors"
          />
          <div className="flex justify-end">
            <button
              type="button"
              onClick={handleAdd}
              disabled={!draft.trim()}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-[11px] font-semibold bg-amber-500/15 text-amber-300 border border-amber-500/30 hover:bg-amber-500/25 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
            >
              <Plus className="w-3 h-3" />
              <span>{addLabel}</span>
            </button>
          </div>
        </div>
      )}

      <HistoryList items={items} maxHeightClass={maxHeightClass} compact={compact} />
    </div>
  );
});

export function LatestRemark({ value, fallback = "—" }: { value: string | null | undefined; fallback?: string }) {
  const entries = useMemo(() => parseRemarks(value), [value]);
  if (entries.length === 0) return <span className="text-neutral-500 italic">{fallback}</span>;
  const latest = entries[0];
  return (
    <div className="min-w-0">
      {latest.t && (
        <div className="text-[9px] text-amber-400/80 mb-0.5">{formatRemarkDateTime(latest.t)}</div>
      )}
      <div className="text-[11px] text-neutral-200 whitespace-pre-wrap break-words">{latest.text}</div>
      {entries.length > 1 && (
        <div className="text-[9px] text-neutral-500 mt-0.5">+{entries.length - 1} autre(s)</div>
      )}
    </div>
  );
}

export function RemarkCell({
  value,
  onAdd,
  placeholder = "Nouvelle remarque...",
  prospectId,
}: {
  value: string | null | undefined;
  onAdd: (nextValue: string) => void;
  placeholder?: string;
  prospectId?: string | null;
}) {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState("");
  const remarks = useMemo(() => parseRemarks(value), [value]);
  const calls = useProspectCalls(prospectId, open);
  const items = useMemo(() => buildHistory(remarks, calls), [remarks, calls]);
  const latest = items[0];

  const submit = () => {
    const text = draft.trim();
    if (!text) return;
    onAdd(addRemarkEntry(value, text));
    setDraft("");
    setOpen(false);
  };

  return (
    <div className="min-w-[180px] max-w-[260px]">
      {latest ? (
        <div className="mb-1">
          {latest.iso && (
            <div className={`text-[9px] mb-0.5 ${latest.kind === "call" ? "text-sky-400/80" : "text-amber-400/80"}`}>
              {formatRemarkDateTime(latest.iso)}
            </div>
          )}
          <div className="text-[11px] text-neutral-200 whitespace-pre-wrap break-words line-clamp-2" title={latest.text}>
            {latest.text}
          </div>
          {items.length > 1 && <div className="text-[9px] text-neutral-500 mt-0.5">+{items.length - 1} autre(s)</div>}
        </div>
      ) : (
        <div className="text-[11px] text-neutral-500 italic mb-1">Aucune remarque</div>
      )}

      {!open ? (
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="text-[10px] px-2 py-1 rounded-md bg-neutral-900 hover:bg-amber-500/10 border border-neutral-800 hover:border-amber-500/30 text-neutral-400 hover:text-amber-300 transition-colors"
        >
          + Ajouter
        </button>
      ) : (
        <div className="space-y-2">
          <textarea
            rows={2}
            autoFocus
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            placeholder={placeholder}
            className="w-full p-2 text-[11px] bg-neutral-950 border border-amber-500/40 rounded-lg text-neutral-100 placeholder:text-neutral-500 focus:outline-none focus:border-amber-500"
          />
          <div className="flex items-center gap-1 justify-end">
            <button
              type="button"
              onClick={() => {
                setOpen(false);
                setDraft("");
              }}
              className="text-[10px] px-2 py-1 rounded-md text-neutral-400 hover:text-neutral-200"
            >
              Annuler
            </button>
            <button
              type="button"
              onClick={submit}
              disabled={!draft.trim()}
              className="text-[10px] px-2 py-1 rounded-md bg-amber-500/20 text-amber-300 border border-amber-500/30 disabled:opacity-50"
            >
              Enregistrer
            </button>
          </div>
          <HistoryList items={items} maxHeightClass="max-h-44" compact />
        </div>
      )}
    </div>
  );
}
