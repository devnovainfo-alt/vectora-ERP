"use client";

import React, { useMemo, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { CalendarDays, MessageSquare, Phone, PhoneCall } from "lucide-react";
import { buildWhatsAppUrl } from "@/lib/utils";
import {
  addCommercialRemark,
  completeCommercialActivity,
  rescheduleCommercialActivity,
  scheduleCommercialActivity,
} from "@/actions/commercialDesk";

type CallResultValue =
  | "NO_ANSWER"
  | "UNREACHABLE"
  | "INTERESTED"
  | "NOT_INTERESTED"
  | "CALLBACK_REQUESTED"
  | "APPOINTMENT_BOOKED";

interface RemarkPreview {
  t: string | null;
  by: string | null;
  text: string;
}

interface Contact {
  id: string;
  companyName: string;
  contactName: string | null;
  phone: string;
  status: string;
  callStatus?: string | null;
  remarks: RemarkPreview[];
}

interface FollowUpItem {
  id: string;
  scheduledAt: string;
  notes: string | null;
  sourceType: string | null;
  delayLabel: string | null;
  prospect: { id: string; companyName: string; phone: string; contactName: string | null } | null;
  client: { id: string; companyName: string; phone: string; contactName: string | null } | null;
}

interface TaskItem {
  id: string;
  title: string;
  dueDate: string | null;
  status: string;
  clientName: string;
}

interface Props {
  prospects: Contact[];
  clients: Contact[];
  followUps: FollowUpItem[];
  tasks: TaskItem[];
}

const RESULTS: { value: CallResultValue; label: string }[] = [
  { value: "NO_ANSWER", label: "Pas de réponse" },
  { value: "UNREACHABLE", label: "Injoignable" },
  { value: "CALLBACK_REQUESTED", label: "À rappeler" },
  { value: "INTERESTED", label: "Intéressé" },
  { value: "NOT_INTERESTED", label: "Pas intéressé" },
  { value: "APPOINTMENT_BOOKED", label: "RDV pris" },
];

function algiersDate(value: Date | string) {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Africa/Algiers",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(typeof value === "string" ? new Date(value) : value);
}

function algiersTime(value: string) {
  return new Date(value).toLocaleTimeString("fr-FR", {
    timeZone: "Africa/Algiers",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function startOfWeek(date: Date) {
  const copy = new Date(date);
  const day = copy.getDay();
  const diff = day === 0 ? -6 : 1 - day;
  copy.setDate(copy.getDate() + diff);
  copy.setHours(0, 0, 0, 0);
  return copy;
}

function addDays(dateStr: string, days: number) {
  const [year, month, day] = dateStr.split("-").map(Number);
  const next = new Date(year, month - 1, day + days);
  const y = next.getFullYear();
  const m = String(next.getMonth() + 1).padStart(2, "0");
  const d = String(next.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function CommercialSalesDesk({ prospects, clients, followUps, tasks }: Props) {
  const [weekStart, setWeekStart] = useState(() => startOfWeek(new Date()));
  const [selectedDay, setSelectedDay] = useState(() => algiersDate(new Date()));
  const [target, setTarget] = useState("");
  const [contactQuery, setContactQuery] = useState("");
  const [kind, setKind] = useState<"CALL" | "FOLLOWUP">("CALL");
  const [time, setTime] = useState("10:00");
  const [note, setNote] = useState("");
  const [remark, setRemark] = useState("");
  const [message, setMessage] = useState<string | null>(null);
  const [closingId, setClosingId] = useState<string | null>(null);
  const [closeResult, setCloseResult] = useState<CallResultValue>("CALLBACK_REQUESTED");
  const [closeComment, setCloseComment] = useState("");
  const [movingId, setMovingId] = useState<string | null>(null);
  const [moveDay, setMoveDay] = useState(() => addDays(algiersDate(new Date()), 1));
  const [moveTime, setMoveTime] = useState("10:00");
  const router = useRouter();
  const [pending, startTransition] = useTransition();

  const days = useMemo(() => {
    return Array.from({ length: 7 }, (_, index) => {
      const date = new Date(weekStart);
      date.setDate(weekStart.getDate() + index);
      return date;
    });
  }, [weekStart]);

  const itemsByDay = useMemo(() => {
    const map = new Map<string, { id: string; label: string; kind: string; phone?: string; name: string; followUpId?: string; href?: string }[]>();
    const push = (
      dateStr: string,
      item: { id: string; label: string; kind: string; phone?: string; name: string; followUpId?: string; href?: string }
    ) => {
      const list = map.get(dateStr) || [];
      list.push(item);
      map.set(dateStr, list);
    };
    for (const followUp of followUps) {
      const name = followUp.prospect?.companyName || followUp.client?.companyName || "Contact";
      const call = followUp.sourceType === "COMMERCIAL_CALL";
      push(algiersDate(followUp.scheduledAt), {
        id: followUp.id,
        followUpId: followUp.id,
        label: `${algiersTime(followUp.scheduledAt)} · ${call ? "Appel" : "Relance"} · ${name}`,
        kind: call ? "call" : "followup",
        phone: followUp.prospect?.phone || followUp.client?.phone,
        name,
        href: followUp.client ? `/clients/${followUp.client.id}` : "/prospection",
      });
    }
    for (const task of tasks) {
      if (!task.dueDate) continue;
      push(algiersDate(task.dueDate), {
        id: task.id,
        label: `Tâche · ${task.title} · ${task.clientName}`,
        kind: "task",
        name: task.clientName,
      });
    }
    return map;
  }, [followUps, tasks]);

  const today = algiersDate(new Date());
  const overdue = followUps.filter((item) => algiersDate(item.scheduledAt) < today);
  const todayCalls = followUps
    .filter((item) => algiersDate(item.scheduledAt) === today)
    .sort((a, b) => new Date(a.scheduledAt).getTime() - new Date(b.scheduledAt).getTime());
  const selectedItems = itemsByDay.get(selectedDay) || [];
  const undatedTasks = tasks.filter((task) => !task.dueDate);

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
        setMessage(activity === "CALL" ? "Appel ajouté au calendrier." : "Relance ajoutée au calendrier.");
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

  const closeCall = (followUpId: string) => {
    startTransition(async () => {
      try {
        await completeCommercialActivity({
          followUpId,
          result: closeResult,
          comment: closeComment,
        });
        setClosingId(null);
        setCloseComment("");
        setMessage(
          closeResult === "NOT_INTERESTED"
            ? "Appel enregistré. Ce contact est retiré de la relance."
            : closeResult === "UNREACHABLE"
              ? "Appel enregistré. Le prospect injoignable est à relancer après 1 jour."
              : "Appel enregistré. La prochaine relance est ajoutée au calendrier quand le résultat le demande."
        );
        router.refresh();
      } catch (error) {
        setMessage(error instanceof Error ? error.message : "Impossible d'enregistrer l'appel.");
      }
    });
  };

  const moveCall = (followUpId: string) => {
    startTransition(async () => {
      try {
        await rescheduleCommercialActivity({
          followUpId,
          scheduledAt: `${moveDay}T${moveTime}`,
        });
        setMovingId(null);
        setSelectedDay(moveDay);
        setMessage("Appel reporté dans le calendrier.");
        router.refresh();
      } catch (error) {
        setMessage(error instanceof Error ? error.message : "Impossible de reporter.");
      }
    });
  };

  const renderFollowUpActions = (followUp: FollowUpItem) => {
    const phone = followUp.prospect?.phone || followUp.client?.phone;
    const name = followUp.prospect?.companyName || followUp.client?.companyName || "Contact";
    const href = followUp.client ? `/clients/${followUp.client.id}` : "/prospection";
    const call = followUp.sourceType === "COMMERCIAL_CALL";
    return (
      <div key={followUp.id} className="rounded-xl border border-neutral-800 bg-neutral-950/70 px-3 py-2 space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <p className="text-xs font-semibold text-neutral-100">
              {algiersTime(followUp.scheduledAt)} · {call ? "Appel" : "Relance"} · {name}
            </p>
            <p className="text-[11px] text-neutral-400">{followUp.notes || followUp.delayLabel || "Sans note"}</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {phone && (
              <>
                <a href={`tel:${phone}`} className="inline-flex items-center gap-1 text-xs text-emerald-400">
                  <Phone className="w-3.5 h-3.5" />
                  Appeler
                </a>
                <a href={buildWhatsAppUrl(phone, name, followUp.prospect?.contactName || followUp.client?.contactName)} target="_blank" rel="noreferrer" className="text-xs text-emerald-300">
                  WhatsApp
                </a>
              </>
            )}
            <Link href={href} className="text-xs text-blue-400">Fiche</Link>
            <button type="button" className="text-xs text-blue-300" onClick={() => { setClosingId(followUp.id); setMovingId(null); }}>
              Résultat
            </button>
            <button type="button" className="text-xs text-amber-300" onClick={() => { setMovingId(followUp.id); setClosingId(null); setMoveDay(addDays(today, 1)); }}>
              Reporter
            </button>
          </div>
        </div>
        {closingId === followUp.id && (
          <div className="grid grid-cols-1 sm:grid-cols-[1fr_1fr_auto] gap-2">
            <select value={closeResult} onChange={(e) => setCloseResult(e.target.value as CallResultValue)} className="h-9 px-2 text-xs rounded-xl bg-neutral-950 border border-neutral-800 text-neutral-100">
              {RESULTS.map((item) => (
                <option key={item.value} value={item.value}>{item.label}</option>
              ))}
            </select>
            <input value={closeComment} onChange={(e) => setCloseComment(e.target.value)} placeholder="Compte rendu, enregistré en remarque" className="h-9 px-3 text-xs rounded-xl bg-neutral-950 border border-neutral-800 text-neutral-100" />
            <button type="button" disabled={pending} onClick={() => closeCall(followUp.id)} className="px-3 py-2 rounded-xl text-xs font-bold bg-blue-600 text-white disabled:opacity-50">
              Enregistrer
            </button>
          </div>
        )}
        {movingId === followUp.id && (
          <div className="grid grid-cols-1 sm:grid-cols-[1fr_1fr_auto] gap-2">
            <input type="date" value={moveDay} onChange={(e) => setMoveDay(e.target.value)} className="h-9 px-2 text-xs rounded-xl bg-neutral-950 border border-neutral-800 text-neutral-100" />
            <input type="time" value={moveTime} onChange={(e) => setMoveTime(e.target.value)} className="h-9 px-2 text-xs rounded-xl bg-neutral-950 border border-neutral-800 text-neutral-100" />
            <button type="button" disabled={pending} onClick={() => moveCall(followUp.id)} className="px-3 py-2 rounded-xl text-xs font-bold bg-amber-500/20 text-amber-200 border border-amber-500/30 disabled:opacity-50">
              Confirmer le report
            </button>
          </div>
        )}
      </div>
    );
  };

  return (
    <section className="space-y-4">
      <div className="glass-card rounded-2xl p-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-bold text-neutral-100">Bureau commercial</h2>
            <p className="text-xs text-neutral-400 mt-1">
              Programmez les appels et les relances dans le calendrier, notez une remarque sur la fiche, et gardez les tâches commerciales visibles.
            </p>
          </div>
          <div className="flex flex-wrap gap-2 text-xs">
            <Link href="/relances" className="px-3 py-1.5 rounded-xl border border-neutral-800 text-neutral-200">Relances</Link>
            <Link href="/rendez-vous" className="px-3 py-1.5 rounded-xl border border-neutral-800 text-neutral-200">Calendrier</Link>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
        <div className="glass-card rounded-2xl p-4 space-y-2">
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

        <div className="glass-card rounded-2xl p-4 space-y-2">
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
              {selectedContact.remarks.length === 0 ? (
                <p className="text-[11px] text-neutral-500">Aucune remarque pour le moment.</p>
              ) : (
                selectedContact.remarks.map((entry, index) => (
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

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div className="glass-card rounded-2xl p-4">
          <p className="text-[11px] text-neutral-400">Appels et relances du jour</p>
          <p className="text-2xl font-bold text-neutral-100">{todayCalls.length}</p>
        </div>
        <div className="glass-card rounded-2xl p-4">
          <p className="text-[11px] text-neutral-400">Relances en retard</p>
          <p className="text-2xl font-bold text-amber-300">{overdue.length}</p>
        </div>
        <div className="glass-card rounded-2xl p-4">
          <p className="text-[11px] text-neutral-400">Tâches commerciales ouvertes</p>
          <p className="text-2xl font-bold text-neutral-100">{tasks.length}</p>
        </div>
      </div>

      <div className="glass-card rounded-2xl p-4 space-y-3">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <CalendarDays className="w-4 h-4 text-blue-400" />
            <h3 className="text-sm font-bold text-neutral-100">Calendrier des appels et relances</h3>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" className="px-2 py-1 rounded-lg text-xs bg-neutral-800 text-neutral-200" onClick={() => {
              const next = new Date(weekStart);
              next.setDate(next.getDate() - 7);
              setWeekStart(next);
            }}>
              Semaine précédente
            </button>
            <button type="button" className="px-2 py-1 rounded-lg text-xs bg-neutral-800 text-neutral-200" onClick={() => setWeekStart(startOfWeek(new Date()))}>
              Cette semaine
            </button>
            <button type="button" className="px-2 py-1 rounded-lg text-xs bg-neutral-800 text-neutral-200" onClick={() => {
              const next = new Date(weekStart);
              next.setDate(next.getDate() + 7);
              setWeekStart(next);
            }}>
              Semaine suivante
            </button>
          </div>
        </div>

        <div className="grid grid-cols-2 md:grid-cols-7 gap-2">
          {days.map((day) => {
            const dateStr = algiersDate(day);
            const items = itemsByDay.get(dateStr) || [];
            const active = selectedDay === dateStr;
            return (
              <button
                key={dateStr}
                type="button"
                onClick={() => setSelectedDay(dateStr)}
                className={`min-h-[92px] rounded-xl border p-2 text-left ${
                  active ? "border-blue-500 bg-blue-500/10" : "border-neutral-800 bg-neutral-950/60"
                }`}
              >
                <p className="text-[11px] font-bold text-neutral-200">
                  {day.toLocaleDateString("fr-FR", { weekday: "short", day: "numeric", timeZone: "Africa/Algiers" })}
                </p>
                <p className="text-[10px] text-neutral-400 mt-1">{items.length} élément{items.length > 1 ? "s" : ""}</p>
                {items.slice(0, 2).map((item) => (
                  <p key={`${item.kind}-${item.id}`} className="text-[10px] text-neutral-300 truncate mt-0.5">{item.label}</p>
                ))}
              </button>
            );
          })}
        </div>

        <div className="space-y-1.5">
          <p className="text-xs font-semibold text-neutral-200">
            Programme du {new Date(`${selectedDay}T12:00:00`).toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long" })}
          </p>
          {selectedItems.length === 0 ? (
            <p className="text-xs text-neutral-500">Aucun appel, relance ou tâche ce jour. Les tâches déjà prévues restent affichées ici.</p>
          ) : (
            selectedItems.map((item) => {
              const followUp = item.followUpId ? followUps.find((entry) => entry.id === item.followUpId) : null;
              if (followUp) return renderFollowUpActions(followUp);
              return (
                <div key={`${item.kind}-${item.id}`} className="rounded-xl border border-neutral-800 bg-neutral-950/70 px-3 py-2">
                  <p className="text-xs text-neutral-200">{item.label}</p>
                </div>
              );
            })
          )}
        </div>
      </div>

      <div className="glass-card rounded-2xl p-4 space-y-2">
        <h3 className="text-sm font-bold text-neutral-100">À rappeler aujourd'hui</h3>
        {todayCalls.length === 0 ? (
          <p className="text-xs text-neutral-500">Aucun appel ou relance prévu aujourd'hui.</p>
        ) : (
          todayCalls.map((item) => renderFollowUpActions(item))
        )}
      </div>

      {undatedTasks.length > 0 && (
        <div className="glass-card rounded-2xl p-4 space-y-1.5">
          <h3 className="text-sm font-bold text-neutral-100">Tâches sans date</h3>
          {undatedTasks.map((task) => (
            <p key={task.id} className="text-xs text-neutral-300">{task.title} · {task.clientName}</p>
          ))}
        </div>
      )}
    </section>
  );
}
