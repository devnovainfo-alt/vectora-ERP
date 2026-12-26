"use client";

import React, { useState } from "react";
import { TaskPriority } from "@prisma/client";
import { Modal } from "@/components/ui/Modal";
import { createUnifiedCalendarTaskAction } from "@/actions/calendarTasks";
import { CalendarTaskContactPicker, type TaskContact } from "@/components/appointments/CalendarTaskContactPicker";
import { TaskAssigneePicker } from "@/components/production/TaskAssigneePicker";

type Domain = "TECH" | "COMMERCIAL";

const fieldClass =
  "w-full px-3 py-2 text-sm bg-neutral-900 border border-neutral-800 rounded-xl text-neutral-100 focus:outline-none focus:border-blue-500";

export function CreateCalendarTask({
  initialDate,
  domains,
  clients,
  users,
  onClose,
  onCreated,
  switcher,
}: {
  initialDate: string;
  domains: Domain[];
  clients: { id: string; companyName: string }[];
  users: { id: string; name: string; role?: string }[];
  onClose: () => void;
  onCreated: (date: string) => void;
  switcher?: React.ReactNode;
}) {
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [contact, setContact] = useState<TaskContact | null>(null);
  const [date, setDate] = useState(initialDate);
  const [time, setTime] = useState("");
  const [domain, setDomain] = useState<Domain>(domains[0] || "TECH");
  const [priority, setPriority] = useState<TaskPriority>(TaskPriority.MEDIUM);
  const [assigneeIds, setAssigneeIds] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (saving) return;
    if (!contact) {
      setError("Choisissez un client ou un prospect.");
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const result = await createUnifiedCalendarTaskAction({
        ...(contact.kind === "prospect" ? { prospectId: contact.id } : { clientId: contact.id }),
        title,
        description,
        dueDate: date,
        ...(time ? { dueTime: time } : {}),
        domain,
        priority,
        assigneeIds,
      });
      if (!result.success) {
        setError(result.error);
        return;
      }
      onCreated(date);
    } catch {
      setError("Impossible de créer la tâche.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal isOpen onClose={() => { if (!saving) onClose(); }} title="Nouvelle tâche">
      {!saving && switcher}
      <form onSubmit={submit} className="space-y-3">
        <label className="block space-y-1 text-xs font-medium text-neutral-300">
          <span>Titre *</span>
          <input required value={title} onChange={(e) => setTitle(e.target.value)} className={fieldClass} />
        </label>
        <div className="space-y-1 text-xs font-medium text-neutral-300">
          <span>Client / Prospect *</span>
          <CalendarTaskContactPicker clients={clients} value={contact} onChange={setContact} />
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <label className="block space-y-1 text-xs font-medium text-neutral-300">
            <span>Type de tâche</span>
            <select value={domain} onChange={(e) => setDomain(e.target.value as Domain)} className={fieldClass}>
              {domains.map((d) => (
                <option key={d} value={d}>{d === "COMMERCIAL" ? "Tâche commerciale" : "Tâche de production"}</option>
              ))}
            </select>
          </label>
          <label className="block space-y-1 text-xs font-medium text-neutral-300">
            <span>Date *</span>
            <input required type="date" value={date} onChange={(e) => setDate(e.target.value)} className={fieldClass} />
          </label>
        </div>
        <label className="block space-y-1 text-xs font-medium text-neutral-300">
          <span>Heure de la tâche (facultative)</span>
          <input type="time" value={time} onChange={(e) => setTime(e.target.value)} className={fieldClass} />
          <span className="block text-[11px] font-normal text-neutral-400">
            Rappel 30 minutes avant. Sans heure indiquée, la tâche est prévue à 09:00 (heure d&apos;Algérie).
          </span>
        </label>
        <label className="block space-y-1 text-xs font-medium text-neutral-300">
          <span>Priorité</span>
          <select value={priority} onChange={(e) => setPriority(e.target.value as TaskPriority)} className={fieldClass}>
            <option value="LOW">Basse</option>
            <option value="MEDIUM">Moyenne</option>
            <option value="HIGH">Haute</option>
            <option value="URGENT">Urgente</option>
          </select>
        </label>
        <TaskAssigneePicker users={users} value={assigneeIds} onChange={setAssigneeIds} disabled={saving} />
        <label className="block space-y-1 text-xs font-medium text-neutral-300">
          <span>Description</span>
          <textarea value={description} onChange={(e) => setDescription(e.target.value)} rows={3} className={fieldClass} />
        </label>
        {error && <p role="alert" className="text-xs text-rose-400">{error}</p>}
        <div className="flex justify-end gap-2">
          <button type="button" disabled={saving} onClick={onClose} className="px-3 py-2 rounded-xl text-xs font-semibold border border-neutral-700 text-neutral-200 cursor-pointer disabled:opacity-50">
            Annuler
          </button>
          <button type="submit" disabled={saving || !title.trim()} className="px-3 py-2 rounded-xl text-xs font-semibold bg-blue-600 text-white hover:bg-blue-500 cursor-pointer disabled:opacity-50">
            {saving ? "Création..." : "Créer la tâche"}
          </button>
        </div>
      </form>
    </Modal>
  );
}
