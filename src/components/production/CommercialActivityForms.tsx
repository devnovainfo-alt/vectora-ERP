"use client";

import React, { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { MessageSquare, PhoneCall } from "lucide-react";
import { addCommercialRemark, scheduleCommercialActivity } from "@/actions/commercialDesk";

export interface CommercialFormRemark {
  t: string | null;
  by: string | null;
  text: string;
}

export interface CommercialFormContact {
  id: string;
  companyName: string;
  contactName: string | null;
  phone: string;
  remarks?: CommercialFormRemark[];
}

interface Props {
  prospects: CommercialFormContact[];
  clients: CommercialFormContact[];
  compact?: boolean;
  selectedDay?: string;
  onSelectedDayChange?: (day: string) => void;
  onScheduled?: () => void;
}

function algiersDate(value: Date | string) {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Africa/Algiers",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(typeof value === "string" ? new Date(value) : value);
}

function addDays(dateStr: string, days: number) {
  const [year, month, day] = dateStr.split("-").map(Number);
  const next = new Date(year, month - 1, day + days);
  const y = next.getFullYear();
  const m = String(next.getMonth() + 1).padStart(2, "0");
  const d = String(next.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function CommercialActivityForms({
  prospects,
  clients,
  compact = false,
  selectedDay: selectedDayProp,
  onSelectedDayChange,
  onScheduled,
}: Props) {
  const [target, setTarget] = useState("");
  const [contactQuery, setContactQuery] = useState("");
  const [kind, setKind] = useState<"CALL" | "FOLLOWUP">("CALL");
  const [internalDay, setInternalDay] = useState(() => algiersDate(new Date()));
  const selectedDay = selectedDayProp || internalDay;
  const setSelectedDay = (day: string) => {
    setInternalDay(day);
    onSelectedDayChange?.(day);
  };
  const [time, setTime] = useState("10:00");
  const [note, setNote] = useState("");
  const [remark, setRemark] = useState("");
  const [message, setMessage] = useState<string | null>(null);
  const router = useRouter();
  const [pending, startTransition] = useTransition();

  const contacts = [
    ...prospects.map((item) => ({ ...item, group: "prospect" as const })),
    ...clients.map((item) => ({ ...item, group: "client" as const })),
  ];
  const visibleContacts = contacts.filter((contact) => {
    const query = contactQuery.trim().toLowerCase();
    if (!query) return true;
    return [contact.companyName, contact.contactName, contact.phone]
      .filter(Boolean)
      .some((value) => String(value).toLowerCase().includes(query));
  });
  const selectedContact = contacts.find((contact) => `${contact.group}:${contact.id}` === target) || null;
  const today = algiersDate(new Date());

  const parseTarget = () => {
    const [group, id] = target.split(":");
    if (group === "prospect") return { prospectId: id };
    if (group === "client") return { clientId: id };
    return null;
  };

  const schedule = (day = selectedDay, at = time, activity = kind) => {
    const parsed = parseTarget();
    if (!parsed) {
      setMessage("Choisissez un prospect ou un client.");
      return;
    }
    startTransition(async () => {
      try {
        await scheduleCommercialActivity({
          kind: activity,
          ...parsed,
          scheduledAt: `${day}T${at}`,
          notes: note,
        });
        setNote("");
        setMessage(activity === "CALL" ? "Appel ajouté au calendrier, aux tâches et aux relances." : "Relance ajoutée au calendrier, aux tâches et aux relances.");
        onScheduled?.();
        router.refresh();
      } catch (error) {
        setMessage(error instanceof Error ? error.message : "Impossible de programmer.");
      }
    });
  };

  const saveRemark = () => {
    const parsed = parseTarget();
    if (!parsed) {
      setMessage("Choisissez un prospect ou un client.");
      return;
    }
    startTransition(async () => {
      try {
        await addCommercialRemark({ ...parsed, text: remark });
        setRemark("");
        setMessage("Remarque enregistrée sur la fiche, même si des tâches sont en cours.");
        router.refresh();
      } catch (error) {
        setMessage(error instanceof Error ? error.message : "Impossible d'enregistrer la remarque.");
      }
    });
  };

  const gridClass = compact ? "grid grid-cols-1 gap-3" : "grid grid-cols-1 lg:grid-cols-2 gap-3";
  const cardClass = compact
    ? "rounded-2xl border border-neutral-800 bg-neutral-950/70 p-4 space-y-2"
    : "glass-card rounded-2xl p-4 space-y-2";

  return (
    <div className="space-y-3">
      <div className={gridClass}>
        <div className={cardClass}>
          <div className="flex items-center gap-2">
            <PhoneCall className="w-4 h-4 text-blue-400" />
            <h3 className="text-sm font-bold text-neutral-100">Programmer un appel ou une relance</h3>
          </div>
          <input value={contactQuery} onChange={(e) => setContactQuery(e.target.value)} placeholder="Rechercher un prospect ou un client" className="w-full h-9 px-3 text-xs rounded-xl bg-neutral-950 border border-neutral-800 text-neutral-100" />
          <select value={target} onChange={(e) => setTarget(e.target.value)} className="w-full h-9 px-2 text-xs rounded-xl bg-neutral-950 border border-neutral-800 text-neutral-100">
            <option value="">Prospect ou client</option>
            {visibleContacts.map((contact) => (
              <option key={`${contact.group}-${contact.id}`} value={`${contact.group}:${contact.id}`}>
                {contact.group === "prospect" ? "Prospect" : "Client"} · {contact.companyName}
                {contact.contactName ? ` · ${contact.contactName}` : ""}
              </option>
            ))}
          </select>
          {visibleContacts.length === 0 && (
            <p className="text-[11px] text-neutral-500">Aucun contact assigné ne correspond à cette recherche.</p>
          )}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            <select value={kind} onChange={(e) => setKind(e.target.value as "CALL" | "FOLLOWUP")} className="h-9 px-2 text-xs rounded-xl bg-neutral-950 border border-neutral-800 text-neutral-100">
              <option value="CALL">Appel</option>
              <option value="FOLLOWUP">Relance</option>
            </select>
            <input
              type="date"
              value={selectedDay}
              onChange={(e) => {
                if (e.target.value) setSelectedDay(e.target.value);
              }}
              aria-label="Date de l'appel"
              className="h-9 px-2 text-xs rounded-xl bg-neutral-950 border border-neutral-800 text-neutral-100"
            />
            <input type="time" value={time} onChange={(e) => setTime(e.target.value)} className="h-9 px-2 text-xs rounded-xl bg-neutral-950 border border-neutral-800 text-neutral-100" />
          </div>
          <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Objectif de l'appel ou de la relance" className="w-full h-9 px-3 text-xs rounded-xl bg-neutral-950 border border-neutral-800 text-neutral-100" />
          <div className="flex flex-wrap gap-2">
            <button type="button" disabled={pending} onClick={() => schedule()} className="px-3 py-2 rounded-xl text-xs font-bold bg-blue-600 text-white disabled:opacity-50">
              Ajouter au {selectedDay}
            </button>
            <button type="button" disabled={pending} onClick={() => schedule(today, time, "CALL")} className="px-3 py-2 rounded-xl text-xs font-bold border border-neutral-800 text-neutral-200 disabled:opacity-50">
              Appel aujourd'hui
            </button>
            <button type="button" disabled={pending} onClick={() => schedule(addDays(today, 1), "10:00", "FOLLOWUP")} className="px-3 py-2 rounded-xl text-xs font-bold border border-neutral-800 text-neutral-200 disabled:opacity-50">
              Relance demain 10h
            </button>
          </div>
        </div>

        <div className={cardClass}>
          <div className="flex items-center gap-2">
            <MessageSquare className="w-4 h-4 text-amber-300" />
            <h3 className="text-sm font-bold text-neutral-100">Ajouter une remarque</h3>
          </div>
          <p className="text-[11px] text-neutral-400">
            La remarque s'ajoute à la fiche même si des tâches sont déjà ouvertes. Le contact choisi dans le formulaire d'appel est utilisé ici aussi.
          </p>
          {selectedContact ? (
            <div className="space-y-1">
              <p className="text-xs font-semibold text-neutral-200">{selectedContact.companyName}</p>
              {(selectedContact.remarks || []).length === 0 ? (
                <p className="text-[11px] text-neutral-500">Aucune remarque pour le moment.</p>
              ) : (
                (selectedContact.remarks || []).map((entry, index) => (
                  <p key={`${entry.t || "note"}-${index}`} className="text-[11px] text-neutral-300">
                    {entry.by ? `${entry.by} · ` : ""}{entry.text}
                  </p>
                ))
              )}
            </div>
          ) : (
            <p className="text-[11px] text-neutral-500">Choisissez un prospect ou un client pour voir ses dernières remarques.</p>
          )}
          <textarea value={remark} onChange={(e) => setRemark(e.target.value)} rows={3} placeholder="Remarque commerciale..." className="w-full p-2.5 text-xs rounded-xl bg-neutral-950 border border-neutral-800 text-neutral-100" />
          <button type="button" disabled={pending} onClick={saveRemark} className="px-3 py-2 rounded-xl text-xs font-bold bg-amber-500/20 text-amber-200 border border-amber-500/30 disabled:opacity-50">
            Enregistrer la remarque
          </button>
        </div>
      </div>
      {message && <p className="text-xs text-cyan-300">{message}</p>}
    </div>
  );
}
