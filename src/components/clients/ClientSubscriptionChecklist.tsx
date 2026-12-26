"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { CalendarDays, ChevronLeft, ChevronRight, ListChecks, Plus, RefreshCw } from "lucide-react";
import {
  getSubscriptionChecklistAction,
  syncSubscriptionChecklistAction,
  updateSubscriptionChecklistAction,
} from "@/actions/subscriptionChecklist";
import {
  isChecklistTaskDone,
  type ChecklistItem,
  type ChecklistTask,
  type SubscriptionChecklist,
} from "@/lib/subscriptionChecklist";

const STATUS_LABELS: Record<ChecklistTask["status"], string> = {
  TODO: "À faire",
  IN_PROGRESS: "En cours",
  COMPLETED: "Terminé",
  VALIDATED: "Validé client",
};

function currentMonth() {
  return new Date(Date.now() + 3600000).toISOString().slice(0, 7);
}

function shiftMonth(month: string, offset: number) {
  const [year, m] = month.split("-").map(Number);
  return new Date(Date.UTC(year, m - 1 + offset, 1)).toISOString().slice(0, 7);
}

export function ClientSubscriptionChecklist({
  clientId,
  subscriptionVersion,
}: {
  clientId: string;
  subscriptionVersion: string;
}) {
  const [month, setMonth] = useState(currentMonth);
  const [data, setData] = useState<SubscriptionChecklist | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const sequence = useRef(0);
  const busyRef = useRef(false);

  const load = useCallback(
    async (silent = false) => {
      if (busyRef.current) return;
      const request = ++sequence.current;
      if (!silent) setLoading(true);
      try {
        const result = await getSubscriptionChecklistAction(clientId, month);
        if (request !== sequence.current) return;
        if (result.success) {
          setData(result.data);
          setError("");
        } else {
          setError(result.error);
        }
      } catch {
        if (request === sequence.current) setError("Impossible de charger la checklist.");
      } finally {
        if (request === sequence.current) setLoading(false);
      }
    },
    [clientId, month]
  );

  useEffect(() => {
    setMessage("");
    void load();
    const refresh = () => {
      if (document.visibilityState === "visible") void load(true);
    };
    const timer = window.setInterval(refresh, 15000);
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      sequence.current++;
      window.clearInterval(timer);
      window.removeEventListener("focus", refresh);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [load, subscriptionVersion]);

  const run = async (
    action: () => ReturnType<typeof getSubscriptionChecklistAction>,
    successMessage?: (created: number) => string
  ) => {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    setError("");
    setMessage("");
    sequence.current++;
    try {
      const result = await action();
      if (result.success) {
        setData(result.data);
        if (successMessage) setMessage(successMessage(result.created || 0));
      } else {
        setError(result.error);
      }
    } catch {
      setError("Impossible d'enregistrer la modification.");
    } finally {
      busyRef.current = false;
      setBusy(false);
      setLoading(false);
    }
  };

  const visible = data && data.month === month && data.clientId === clientId ? data : null;
  const items = visible?.items || [];
  const done = items.filter((item) => isChecklistTaskDone(item.task)).length;
  const missing = items.filter((item) => !item.task).length;
  const percent = items.length ? Math.round((done / items.length) * 100) : 0;
  const monthLabel = new Intl.DateTimeFormat("fr-FR", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(`${month}-01T00:00:00.000Z`));

  const renderRow = (
    key: string,
    label: string,
    task: ChecklistTask | null,
    target: { key?: string; taskId?: string },
    item?: ChecklistItem
  ) => {
    const checked = isChecklistTaskDone(task);
    const disabled = busy || !visible?.canEdit;
    return (
      <li
        key={key}
        className="flex flex-col sm:flex-row sm:items-center gap-2 sm:gap-3 p-3 rounded-xl bg-neutral-950/60 border border-neutral-800/80"
      >
        <label className="flex items-start gap-3 flex-1 min-w-0 cursor-pointer">
          <input
            type="checkbox"
            checked={checked}
            disabled={disabled}
            onChange={(e) => {
              const completed = e.target.checked;
              void run(() => updateSubscriptionChecklistAction(clientId, month, target, { completed }));
            }}
            className="mt-0.5 w-4 h-4 shrink-0 accent-blue-500 cursor-pointer disabled:cursor-default"
          />
          <span className="min-w-0">
            <span className={`block text-xs font-medium break-words ${checked ? "line-through text-neutral-500" : "text-neutral-100"}`}>
              {label}
            </span>
            <span className="block mt-1 text-[11px] text-neutral-400 break-words">
              {task ? STATUS_LABELS[task.status] : "Non programmé"}
              {task && task.assignees.length > 0 ? ` · ${task.assignees.join(", ")}` : ""}
              {item?.frequency === "yearly" ? " · Annuel" : item?.frequency === "once" ? " · Une seule fois" : ""}
            </span>
            {task && item && !task.title.includes(item.label) && (
              <span className="block mt-0.5 text-[11px] text-neutral-500 break-words">{task.title}</span>
            )}
          </span>
        </label>
        <div className="flex items-center gap-2 pl-7 sm:pl-0">
          <input
            type="date"
            aria-label={`Date — ${label}`}
            value={task?.dueDate || ""}
            disabled={disabled}
            onChange={(e) => {
              const dueDate = e.target.value;
              if (dueDate) {
                void run(() => updateSubscriptionChecklistAction(clientId, month, target, { dueDate }));
              }
            }}
            className="h-8 px-2 rounded-lg bg-neutral-900 border border-neutral-700 text-xs text-neutral-200 disabled:opacity-60"
          />
          {!task && item && visible?.canEdit && (
            <button
              type="button"
              disabled={busy}
              onClick={() => void run(() => updateSubscriptionChecklistAction(clientId, month, target, { schedule: true }))}
              className="h-8 px-2 flex items-center gap-1 rounded-lg border border-blue-500/30 bg-blue-500/10 text-[11px] text-blue-300 hover:bg-blue-500/20 disabled:opacity-50 cursor-pointer"
              title={`Programmer le ${item.suggestedDate.split("-").reverse().join("/")}`}
            >
              <Plus className="w-3.5 h-3.5" />
              Programmer
            </button>
          )}
        </div>
      </li>
    );
  };

  return (
    <section className="bg-neutral-900/80 border border-neutral-800 rounded-2xl p-4 sm:p-6 space-y-4">
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div>
          <h3 className="flex items-center gap-2 text-sm font-semibold text-neutral-100">
            <ListChecks className="w-4 h-4 text-blue-400" />
            Checklist de l'abonnement{visible ? ` — ${visible.packName}` : ""}
          </h3>
          <p className="mt-1 text-xs text-neutral-400">
            Les publications et les tâches sont synchronisées avec le Kanban et le calendrier.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            aria-label="Mois précédent"
            disabled={busy}
            onClick={() => setMonth((value) => shiftMonth(value, -1))}
            className="p-2 rounded-lg border border-neutral-700 text-neutral-300 hover:bg-neutral-800 disabled:opacity-50 cursor-pointer"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>
          <span className="min-w-32 text-center text-xs font-semibold text-neutral-200 capitalize">{monthLabel}</span>
          <button
            type="button"
            aria-label="Mois suivant"
            disabled={busy}
            onClick={() => setMonth((value) => shiftMonth(value, 1))}
            className="p-2 rounded-lg border border-neutral-700 text-neutral-300 hover:bg-neutral-800 disabled:opacity-50 cursor-pointer"
          >
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>
      </div>

      {error && (
        <div role="alert" className="flex items-center justify-between gap-3 p-3 rounded-xl bg-red-500/10 border border-red-500/30 text-xs text-red-300">
          <span>{error}</span>
          <button type="button" onClick={() => void load()} className="underline cursor-pointer">Réessayer</button>
        </div>
      )}
      {message && <p role="status" className="text-xs text-emerald-400">{message}</p>}

      {!visible ? (
        loading ? <p className="py-8 text-center text-xs text-neutral-400">Chargement de la checklist…</p> : null
      ) : (
        <>
          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <span className="text-xs font-semibold text-neutral-200">
                {done}/{items.length} terminé{done > 1 ? "s" : ""} ({percent} %)
              </span>
              <div className="flex flex-wrap items-center gap-2">
                <Link href="/production" className="text-xs text-blue-300 hover:underline">Kanban</Link>
                <Link href="/rendez-vous" className="flex items-center gap-1 text-xs text-blue-300 hover:underline">
                  <CalendarDays className="w-3.5 h-3.5" /> Calendrier
                </Link>
                <button
                  type="button"
                  aria-label="Actualiser la checklist"
                  disabled={busy || loading}
                  onClick={() => void load()}
                  className="p-2 rounded-lg border border-neutral-700 text-neutral-300 hover:bg-neutral-800 disabled:opacity-50 cursor-pointer"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />
                </button>
                {visible.canEdit && missing > 0 && (
                  <button
                    type="button"
                    disabled={busy || loading}
                    onClick={() =>
                      void run(
                        () => syncSubscriptionChecklistAction(clientId, month),
                        (created) => `${created} tâche(s) ajoutée(s) au Kanban et au calendrier.`
                      )
                    }
                    className="px-3 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 text-xs font-semibold text-white disabled:opacity-50 cursor-pointer"
                  >
                    {busy ? "Synchronisation…" : `Synchroniser avec le Kanban et le calendrier (${missing})`}
                  </button>
                )}
              </div>
            </div>
            <div
              role="progressbar"
              aria-label="Progression de l'abonnement"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={percent}
              className="h-2 rounded-full bg-neutral-800 overflow-hidden"
            >
              <div className="h-full bg-blue-500 transition-all" style={{ width: `${percent}%` }} />
            </div>
          </div>

          {items.length === 0 && (
            <p className="py-6 text-center text-xs text-neutral-400">
              Aucune publication ni tâche n'est définie pour cet abonnement.
            </p>
          )}

          {(["publication", "service"] as const).map((category) => {
            const group = items.filter((item) => item.category === category);
            if (!group.length) return null;
            return (
              <div key={category} className="space-y-2">
                <h4 className="text-xs font-semibold text-neutral-300">
                  {category === "publication" ? "Publications" : "Tâches de l'abonnement"} (
                  {group.filter((item) => isChecklistTaskDone(item.task)).length}/{group.length})
                </h4>
                <ul className="grid grid-cols-1 2xl:grid-cols-2 gap-2">
                  {group.map((item) => renderRow(item.key, item.label, item.task, { key: item.key }, item))}
                </ul>
              </div>
            );
          })}

          {visible.otherTasks.length > 0 && (
            <details className="rounded-xl border border-neutral-800 p-3">
              <summary className="cursor-pointer text-xs font-semibold text-neutral-300">
                Autres tâches du client ce mois-ci ({visible.otherTasks.length})
              </summary>
              <ul className="mt-3 grid grid-cols-1 2xl:grid-cols-2 gap-2">
                {visible.otherTasks.map((task) => renderRow(task.id, task.title, task, { taskId: task.id }))}
              </ul>
            </details>
          )}
        </>
      )}
    </section>
  );
}
