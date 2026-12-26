"use client";

import React, { useEffect, useState } from "react";
import { TaskPriority, TaskStatus } from "@prisma/client";
import { CalendarClock, Pencil } from "lucide-react";
import {
  getCalendarTaskDetails,
  updateCalendarTaskAction,
} from "@/actions/calendarTasks";
import { updateTaskStatusAction } from "@/actions/production";
import { formatDate, toLocalDateString } from "@/lib/utils";
import { TaskAssigneePicker } from "@/components/production/TaskAssigneePicker";
import { DeleteCalendarTask } from "@/components/appointments/DeleteCalendarTask";
import { SendTaskToGoogleCalendar } from "@/components/appointments/SendTaskToGoogleCalendar";
import { sameTaskAssignees } from "@/lib/taskAssignees";

type Details = Extract<Awaited<ReturnType<typeof getCalendarTaskDetails>>, { success: true }>["task"];
type Collaborator = { id: string; name: string; role?: string };

const PRIORITIES: Record<TaskPriority, string> = {
  LOW: "Basse",
  MEDIUM: "Moyenne",
  HIGH: "Haute",
  URGENT: "Urgente",
};

const fieldClass =
  "w-full px-3 py-2 text-sm bg-neutral-900 border border-neutral-800 rounded-xl text-neutral-100 focus:outline-none focus:border-blue-500";

function addDays(date: string, days: number) {
  const [year, month, day] = date.split("-").map(Number);
  return toLocalDateString(new Date(year, month - 1, day + days));
}

export function CalendarTaskDetails({
  task,
  onChange,
  onDelete,
}: {
  task: { id: string; title: string; status: string; dueDate: string | null; createdAt: string };
  onChange: (changes: { title?: string; status?: string; dueDate?: string | null }) => void;
  onDelete?: () => void;
}) {
  const [details, setDetails] = useState<Details | null>(null);
  const [users, setUsers] = useState<Collaborator[]>([]);
  const [mode, setMode] = useState<"view" | "edit" | "reschedule">("view");
  const [title, setTitle] = useState(task.title);
  const [description, setDescription] = useState("");
  const [priority, setPriority] = useState<TaskPriority>(TaskPriority.MEDIUM);
  const [assigneeIds, setAssigneeIds] = useState<string[]>([]);
  const [date, setDate] = useState(toLocalDateString(task.dueDate || task.createdAt));
  const [time, setTime] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    getCalendarTaskDetails(task.id)
      .then((result) => {
        if (cancelled) return;
        if (result.success) {
          setDetails(result.task);
          setUsers(result.users);
        } else {
          setError(result.error);
        }
      })
      .catch(() => {
        if (!cancelled) setError("Impossible de charger la tâche.");
      });
    return () => {
      cancelled = true;
    };
  }, [task.id]);

  const currentDate = toLocalDateString(task.dueDate || task.createdAt);

  const start = (next: "edit" | "reschedule") => {
    if (!details) return;
    setTitle(details.title);
    setDescription(details.description);
    setPriority(details.priority);
    setAssigneeIds(details.assignees.map((a) => a.id));
    setDate(currentDate);
    setTime(details.dueTime || "");
    setError(null);
    setMessage(null);
    setMode(next);
  };

  const save = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!details || saving) return;
    if (!date) {
      setError("Choisissez une date.");
      return;
    }
    if (mode === "edit" && !title.trim()) {
      setError("Indiquez le titre de la tâche.");
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const result = await updateCalendarTaskAction(
        task.id,
        mode === "reschedule"
          ? { dueDate: date, ...(time !== details.dueTime ? { dueTime: time } : {}) }
          : {
              title: title.trim(),
              ...(description !== details.description ? { description } : {}),
              priority,
              ...(!sameTaskAssignees(assigneeIds, details.assignees.map((a) => a.id)) ? { assigneeIds } : {}),
              ...(date !== currentDate ? { dueDate: date } : {}),
              ...(time !== details.dueTime ? { dueTime: time } : {}),
            }
      );
      if (!result.success) {
        setError(result.error);
        return;
      }
      setDetails(result.task);
      onChange({
        title: result.task.title,
        status: result.task.status,
        dueDate: result.task.dueDate,
      });
      setMessage(mode === "reschedule" ? "La date de la tâche a été modifiée." : "La tâche a été modifiée.");
      setMode("view");
    } catch {
      setError("Impossible d'enregistrer la tâche.");
    } finally {
      setSaving(false);
    }
  };

  const changeStatus = async (status: TaskStatus) => {
    setSaving(true);
    setError(null);
    setMessage(null);
    try {
      const result = await updateTaskStatusAction(task.id, status);
      if (result.success) {
        onChange({ status });
        setDetails((prev) => (prev ? { ...prev, status } : prev));
      }
    } catch {
      setError("Impossible de modifier le statut.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-4">
      {mode === "view" ? (
        <>
          <div className="space-y-3">
            <p className="text-xs text-neutral-400">Statut actuel : {task.status}</p>
            <div className="flex flex-wrap gap-2">
              {(
                [
                  [TaskStatus.TODO, "À faire"],
                  [TaskStatus.IN_PROGRESS, "En cours"],
                  [TaskStatus.COMPLETED, "Terminée"],
                ] as const
              ).map(([status, label]) => (
                <button
                  key={status}
                  type="button"
                  disabled={saving}
                  onClick={() => changeStatus(status)}
                  className={`px-3 py-1.5 rounded-xl text-xs font-semibold border cursor-pointer disabled:opacity-50 ${
                    task.status === status
                      ? "bg-cyan-500/20 text-cyan-100 border-cyan-500/40"
                      : "bg-neutral-900 text-neutral-300 border-neutral-700"
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-2 text-sm text-neutral-200 border-t border-neutral-800 pt-3">
            <p>
              <span className="text-neutral-400">Date : </span>
              {formatDate(currentDate)}
              {details?.dueTime ? ` à ${details.dueTime}` : ""}
            </p>
            {details ? (
              <>
                <p>
                  <span className="text-neutral-400">Collaborateurs assignés : </span>
                  {details.assigneeName || "Non assigné"}
                </p>
                <p>
                  <span className="text-neutral-400">Priorité : </span>
                  {PRIORITIES[details.priority]}
                </p>
                {details.description && (
                  <p className="whitespace-pre-wrap break-words text-neutral-300">{details.description}</p>
                )}
              </>
            ) : (
              !error && <p className="text-xs text-neutral-400">Chargement de la tâche...</p>
            )}
          </div>

          <div className="flex flex-wrap gap-2 pt-1">
            <button
              type="button"
              disabled={!details || saving}
              onClick={() => start("edit")}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold bg-blue-600 text-white hover:bg-blue-500 cursor-pointer disabled:opacity-50"
            >
              <Pencil className="w-3.5 h-3.5" />
              Modifier
            </button>
            <button
              type="button"
              disabled={!details || saving}
              onClick={() => start("reschedule")}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold border border-neutral-700 bg-neutral-900 text-neutral-200 hover:border-blue-500 cursor-pointer disabled:opacity-50"
            >
              <CalendarClock className="w-3.5 h-3.5" />
              Reporter la date
            </button>
            {onDelete && (
              <DeleteCalendarTask
                taskId={task.id}
                title={details?.title || task.title}
                disabled={!details || saving}
                onDeleted={onDelete}
                onDeletingChange={setSaving}
              />
            )}
            <SendTaskToGoogleCalendar taskId={task.id} disabled={!details || saving || !task.dueDate} />
          </div>
        </>
      ) : (
        <form onSubmit={save} className="space-y-3">
          <h4 className="text-sm font-semibold text-neutral-100">
            {mode === "edit" ? "Modifier la tâche" : "Reporter la date"}
          </h4>
          <fieldset disabled={saving} className="space-y-3">
            {mode === "edit" && (
              <>
                <label className="block space-y-1 text-xs font-medium text-neutral-300">
                  <span>Titre *</span>
                  <input required value={title} onChange={(e) => setTitle(e.target.value)} className={fieldClass} />
                </label>
                <label className="block space-y-1 text-xs font-medium text-neutral-300">
                  <span>Description</span>
                  <textarea
                    rows={3}
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    className={fieldClass}
                  />
                </label>
                <TaskAssigneePicker
                  users={[
                    ...users,
                    ...(details?.assignees || []).filter((a) => !users.some((u) => u.id === a.id)),
                  ]}
                  value={assigneeIds}
                  onChange={setAssigneeIds}
                  disabled={saving}
                />
                <label className="block space-y-1 text-xs font-medium text-neutral-300">
                  <span>Priorité</span>
                  <select
                    value={priority}
                    onChange={(e) => setPriority(e.target.value as TaskPriority)}
                    className={fieldClass}
                  >
                    {Object.entries(PRIORITIES).map(([value, label]) => (
                      <option key={value} value={value}>
                        {label}
                      </option>
                    ))}
                  </select>
                </label>
              </>
            )}

            <label className="block space-y-1 text-xs font-medium text-neutral-300">
              <span>{mode === "reschedule" ? "Nouvelle date *" : "Date *"}</span>
              <input
                type="date"
                required
                value={date}
                onChange={(e) => setDate(e.target.value)}
                className={fieldClass}
              />
            </label>

            <label className="block space-y-1 text-xs font-medium text-neutral-300">
              <span>Heure de la tâche (facultative)</span>
              <input type="time" value={time} onChange={(e) => setTime(e.target.value)} className={fieldClass} />
              <span className="block text-[11px] font-normal text-neutral-400">
                Rappel 30 minutes avant. Sans heure indiquée, la tâche est prévue à 09:00 (heure d&apos;Algérie).
              </span>
            </label>

            {mode === "reschedule" && (
              <div className="flex flex-wrap gap-2">
                {[
                  [1, "+1 jour"],
                  [3, "+3 jours"],
                  [7, "+1 semaine"],
                ].map(([days, label]) => (
                  <button
                    key={days}
                    type="button"
                    onClick={() => setDate(addDays(currentDate, Number(days)))}
                    className="px-3 py-1.5 rounded-xl text-xs border border-neutral-700 bg-neutral-900 text-neutral-300 cursor-pointer"
                  >
                    {label}
                  </button>
                ))}
              </div>
            )}

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => {
                  setMode("view");
                  setError(null);
                }}
                className="px-3 py-2 rounded-xl text-xs font-semibold border border-neutral-700 text-neutral-300 cursor-pointer"
              >
                Annuler
              </button>
              <button
                type="submit"
                className="px-3 py-2 rounded-xl text-xs font-semibold bg-blue-600 text-white hover:bg-blue-500 cursor-pointer disabled:opacity-50"
              >
                {saving ? "Enregistrement..." : "Enregistrer"}
              </button>
            </div>
          </fieldset>
        </form>
      )}

      {error && (
        <p role="alert" className="text-xs text-red-500">
          {error}
        </p>
      )}
      {message && (
        <p role="status" className="text-xs text-emerald-600">
          {message}
        </p>
      )}
    </div>
  );
}
