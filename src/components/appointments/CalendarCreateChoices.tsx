"use client";

import React from "react";
import { CalendarPlus, ListTodo, PhoneCall } from "lucide-react";

export type CalendarCreateKind = "task" | "appointment" | "contact";

export function CalendarCreateChoices({
  onSelect,
  canTask,
  canAppointment,
  canContact,
  active,
}: {
  onSelect: (kind: CalendarCreateKind) => void;
  canTask: boolean;
  canAppointment: boolean;
  canContact: boolean;
  active?: CalendarCreateKind;
}) {
  const choices = [
    {
      kind: "task" as const,
      label: "Ajouter une tâche",
      description: "Production ou commercial",
      icon: ListTodo,
      enabled: canTask,
      style: "bg-cyan-500/10 border-cyan-500/30 text-cyan-200 hover:bg-cyan-500/20",
    },
    {
      kind: "appointment" as const,
      label: "Ajouter un rendez-vous",
      description: "Rencontre ou séance de travail",
      icon: CalendarPlus,
      enabled: canAppointment,
      style: "bg-purple-500/10 border-purple-500/30 text-purple-200 hover:bg-purple-500/20",
    },
    {
      kind: "contact" as const,
      label: "Ajouter un contact commercial",
      description: "Appel, WhatsApp, e-mail ou visite",
      icon: PhoneCall,
      enabled: canContact,
      style: "bg-emerald-500/10 border-emerald-500/30 text-emerald-200 hover:bg-emerald-500/20",
    },
  ];

  return (
    <div role="group" aria-label="Ajouter au calendrier" className="grid grid-cols-3 gap-2 w-full">
      {choices.map((choice) => {
        const Icon = choice.icon;
        return (
          <button
            key={choice.kind}
            type="button"
            disabled={!choice.enabled}
            aria-pressed={active ? active === choice.kind : undefined}
            onClick={() => onSelect(choice.kind)}
            title={choice.enabled ? choice.label : "Votre profil n'a pas accès à cette action."}
            className={`min-w-0 flex flex-col sm:flex-row items-center justify-center gap-1.5 sm:gap-2 rounded-xl border px-2 py-3 text-center sm:text-left transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${choice.style} ${
              active === choice.kind ? "ring-2 ring-current" : ""
            }`}
          >
            <Icon className="w-4 h-4 shrink-0" />
            <span className="min-w-0">
              <span className="block text-[11px] sm:text-xs font-semibold leading-tight">{choice.label}</span>
              <span className="hidden md:block text-[10px] opacity-75 mt-0.5">{choice.description}</span>
            </span>
          </button>
        );
      })}
    </div>
  );
}
