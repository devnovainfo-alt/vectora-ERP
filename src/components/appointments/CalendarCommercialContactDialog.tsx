"use client";

import React, { useEffect, useState } from "react";
import { Modal } from "@/components/ui/Modal";
import {
  createCalendarCommercialContact,
  deleteCalendarCommercialContact,
  searchCalendarCommercialTargets,
  setCalendarCommercialContactCompleted,
  updateCalendarCommercialContact,
} from "@/actions/calendarCommercialContacts";
import {
  COMMERCIAL_CONTACT_CHANNELS,
  type CalendarCommercialContactItem,
  type CommercialContactTarget,
} from "@/lib/commercialContactShared";

const fieldClass =
  "w-full px-3 py-2 text-sm bg-neutral-900 border border-neutral-800 rounded-xl text-neutral-100 focus:outline-none focus:border-emerald-500";
const secondary =
  "px-3 py-2 rounded-xl text-xs font-semibold border border-neutral-700 text-neutral-200 cursor-pointer disabled:opacity-50";

function algiersParts(iso: string) {
  const local = new Date(new Date(iso).getTime() + 60 * 60000).toISOString();
  return { date: local.slice(0, 10), time: local.slice(11, 16) };
}

export function CalendarCommercialContactDialog({
  initialDate,
  contact,
  users,
  currentUserId,
  onClose,
  onSaved,
  switcher,
}: {
  initialDate: string;
  contact?: CalendarCommercialContactItem | null;
  users: { id: string; name: string }[];
  currentUserId?: string;
  onClose: () => void;
  onSaved: (date: string) => void;
  switcher?: React.ReactNode;
}) {
  const initial = contact ? algiersParts(contact.scheduledAt) : { date: initialDate, time: "10:00" };
  const [mode, setMode] = useState<"existing" | "new">("existing");
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<CommercialContactTarget[]>([]);
  const [target, setTarget] = useState<CommercialContactTarget | null>(null);
  const [loading, setLoading] = useState(false);
  const [name, setName] = useState("");
  const [contactName, setContactName] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [sector, setSector] = useState("");
  const [wilaya, setWilaya] = useState("");
  const [date, setDate] = useState(initial.date);
  const [time, setTime] = useState(initial.time);
  const [channel, setChannel] = useState<(typeof COMMERCIAL_CONTACT_CHANNELS)[number]>(
    COMMERCIAL_CONTACT_CHANNELS.find((c) => c === contact?.channel) || "Téléphone"
  );
  const [assignedToId, setAssignedToId] = useState(
    contact?.assignedToId || currentUserId || users[0]?.id || ""
  );
  const [notes, setNotes] = useState(contact?.notes || "");
  const [saving, setSaving] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (contact || mode !== "existing" || target) return;
    let cancelled = false;
    setLoading(true);
    const timer = setTimeout(() => {
      searchCalendarCommercialTargets(query)
        .then((items) => {
          if (!cancelled) setResults(items);
        })
        .catch(() => {
          if (!cancelled) setError("Impossible de rechercher les contacts.");
        })
        .finally(() => {
          if (!cancelled) setLoading(false);
        });
    }, 200);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [query, mode, target, contact]);

  const run = async (action: () => Promise<{ success: boolean; error?: string }>) => {
    if (saving) return;
    setSaving(true);
    setError(null);
    try {
      const result = await action();
      if (!result.success) {
        setError(result.error || "Une erreur est survenue.");
        return;
      }
      onSaved(date);
    } catch {
      setError("Impossible d'enregistrer le contact commercial.");
    } finally {
      setSaving(false);
    }
  };

  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    const schedule = { date, time, channel, assignedToId, notes };
    if (contact) {
      void run(() => updateCalendarCommercialContact(contact.id, schedule));
      return;
    }
    if (mode === "existing" && !target) {
      setError("Choisissez un client ou un prospect.");
      return;
    }
    void run(() =>
      createCalendarCommercialContact({
        ...schedule,
        targetKind: mode === "new" ? "new" : target!.kind,
        targetId: mode === "existing" ? target?.id : undefined,
        ...(mode === "new" ? { name, contactName, phone, email, sector, wilaya } : {}),
      })
    );
  };

  return (
    <Modal
      isOpen
      onClose={() => { if (!saving) onClose(); }}
      title={contact ? `Contact commercial — ${contact.name}` : "Ajouter un contact commercial"}
      description={contact ? `${contact.name}${contact.phone ? ` · ${contact.phone}` : ""}` : "Programmez un échange avec un client ou un prospect"}
    >
      {!saving && switcher}
      <form onSubmit={submit} className="space-y-3">
        <fieldset disabled={saving} className="space-y-3 min-w-0">
          {!contact && (
            <>
              <div className="grid grid-cols-2 gap-2">
                {([
                  ["existing", "Client ou prospect existant"],
                  ["new", "Nouveau contact"],
                ] as const).map(([value, label]) => (
                  <button
                    key={value}
                    type="button"
                    aria-pressed={mode === value}
                    onClick={() => { setMode(value); setError(null); }}
                    className={`${secondary} ${mode === value ? "bg-emerald-500/15 border-emerald-500/50" : ""}`}
                  >
                    {label}
                  </button>
                ))}
              </div>

              {mode === "existing" ? (
                target ? (
                  <div className="flex items-center justify-between gap-2 p-3 rounded-xl border border-emerald-500/30 bg-emerald-500/10 text-xs text-neutral-100">
                    <span className="min-w-0 break-words">
                      <strong>{target.name}</strong>
                      {target.phone ? ` · ${target.phone}` : ""}
                    </span>
                    <button type="button" onClick={() => setTarget(null)} className="underline shrink-0 cursor-pointer">
                      Changer
                    </button>
                  </div>
                ) : (
                  <div className="space-y-1">
                    <label className="block space-y-1 text-xs font-medium text-neutral-300">
                      <span>Client ou prospect *</span>
                      <input
                        type="search"
                        value={query}
                        onChange={(e) => setQuery(e.target.value)}
                        placeholder="Rechercher par nom ou téléphone"
                        className={fieldClass}
                      />
                    </label>
                    <div className="max-h-44 overflow-y-auto rounded-xl border border-neutral-800 divide-y divide-neutral-800">
                      {loading ? (
                        <p className="p-3 text-xs text-neutral-400">Recherche...</p>
                      ) : results.length === 0 ? (
                        <p className="p-3 text-xs text-neutral-400">Aucun contact trouvé.</p>
                      ) : (
                        results.map((item) => (
                          <button
                            type="button"
                            key={`${item.kind}-${item.id}`}
                            data-contact-target=""
                            onClick={() => { setTarget(item); setError(null); }}
                            className="w-full text-left px-3 py-2 text-xs text-neutral-200 hover:bg-neutral-800 cursor-pointer flex justify-between gap-2"
                          >
                            <span className="min-w-0 truncate">
                              {item.name}{item.phone ? ` · ${item.phone}` : ""}
                            </span>
                            <span className="text-neutral-400 shrink-0">
                              {item.kind === "client" ? "Client" : "Prospect"}
                            </span>
                          </button>
                        ))
                      )}
                    </div>
                  </div>
                )
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {([
                    ["Entreprise ou nom *", name, setName, "text", true],
                    ["Téléphone *", phone, setPhone, "tel", true],
                    ["Personne à contacter", contactName, setContactName, "text", false],
                    ["E-mail", email, setEmail, "email", false],
                    ["Secteur", sector, setSector, "text", false],
                    ["Wilaya", wilaya, setWilaya, "text", false],
                  ] as const).map(([label, value, setter, type, required]) => (
                    <label key={label} className="block space-y-1 text-xs font-medium text-neutral-300">
                      <span>{label}</span>
                      <input
                        type={type}
                        required={required}
                        maxLength={type === "tel" ? 50 : 200}
                        value={value}
                        onChange={(e) => setter(e.target.value)}
                        className={fieldClass}
                      />
                    </label>
                  ))}
                  <p className="sm:col-span-2 text-[11px] text-neutral-400">
                    Le nouveau contact sera également ajouté aux prospects.
                  </p>
                </div>
              )}
            </>
          )}

          <div className="grid grid-cols-2 gap-3">
            <label className="block space-y-1 text-xs font-medium text-neutral-300">
              <span>Date *</span>
              <input required type="date" value={date} onChange={(e) => setDate(e.target.value)} className={fieldClass} />
            </label>
            <label className="block space-y-1 text-xs font-medium text-neutral-300">
              <span>Heure *</span>
              <input required type="time" value={time} onChange={(e) => setTime(e.target.value)} className={fieldClass} />
            </label>
            <label className="block space-y-1 text-xs font-medium text-neutral-300">
              <span>Moyen de contact</span>
              <select
                value={channel}
                onChange={(e) => setChannel(e.target.value as (typeof COMMERCIAL_CONTACT_CHANNELS)[number])}
                className={fieldClass}
              >
                {COMMERCIAL_CONTACT_CHANNELS.map((c) => <option key={c} value={c}>{c}</option>)}
              </select>
            </label>
            <label className="block space-y-1 text-xs font-medium text-neutral-300">
              <span>Collaborateur *</span>
              <select required value={assignedToId} onChange={(e) => setAssignedToId(e.target.value)} className={fieldClass}>
                {contact && !users.some((u) => u.id === contact.assignedToId) && (
                  <option value={contact.assignedToId}>{contact.assignedToName}</option>
                )}
                {users.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
              </select>
            </label>
          </div>

          <label className="block space-y-1 text-xs font-medium text-neutral-300">
            <span>Notes</span>
            <textarea rows={3} maxLength={5000} value={notes} onChange={(e) => setNotes(e.target.value)} className={fieldClass} />
          </label>

          {error && <p role="alert" className="text-xs text-rose-400">{error}</p>}

          <div className="flex flex-wrap justify-end gap-2 pt-2">
            <button type="button" onClick={onClose} className={secondary}>Annuler</button>
            <button type="submit" className="px-3 py-2 rounded-xl text-xs font-semibold bg-emerald-600 text-white hover:bg-emerald-500 cursor-pointer disabled:opacity-50">
              {saving ? "Enregistrement..." : contact ? "Enregistrer" : "Programmer le contact"}
            </button>
          </div>
        </fieldset>
      </form>

      {contact && (
        <div className="flex flex-wrap gap-2 pt-3 border-t border-neutral-800">
          <button
            type="button"
            disabled={saving}
            className={secondary}
            onClick={() => void run(() => setCalendarCommercialContactCompleted(contact.id, !contact.completed))}
          >
            {contact.completed ? "Marquer comme à faire" : "Marquer comme effectué"}
          </button>
          {confirmDelete ? (
            <>
              <button
                type="button"
                disabled={saving}
                className="px-3 py-2 rounded-xl text-xs font-semibold bg-rose-600 text-white cursor-pointer disabled:opacity-50"
                onClick={() => void run(() => deleteCalendarCommercialContact(contact.id))}
              >
                Confirmer la suppression
              </button>
              <button type="button" disabled={saving} className={secondary} onClick={() => setConfirmDelete(false)}>
                Conserver
              </button>
            </>
          ) : (
            <button type="button" disabled={saving} className={`${secondary} text-rose-400`} onClick={() => setConfirmDelete(true)}>
              Supprimer
            </button>
          )}
        </div>
      )}
    </Modal>
  );
}
