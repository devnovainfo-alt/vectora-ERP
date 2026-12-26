"use client";

import React from "react";
import { ROLES } from "@/lib/constants";

export function TaskAssigneePicker({
  users,
  value,
  onChange,
  disabled = false,
}: {
  users: { id: string; name: string; role?: string }[];
  value: string[];
  onChange: (ids: string[]) => void;
  disabled?: boolean;
}) {
  const options = [
    ...users,
    ...value
      .filter((id) => !users.some((user) => user.id === id))
      .map((id) => ({ id, name: "Collaborateur inactif", role: undefined })),
  ];

  return (
    <fieldset
      disabled={disabled}
      className="min-w-0 rounded-xl border border-neutral-800 bg-neutral-950 p-2.5 space-y-2 disabled:opacity-60"
    >
      <legend className="px-1 text-xs font-semibold text-neutral-300">
        Collaborateurs assignés ({value.length})
      </legend>
      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
        <span className="text-neutral-400">
          {value.length === 0 ? "Non assigné" : "Cochez un ou plusieurs collaborateurs"}
        </span>
        <div className="flex gap-3">
          {users.length > 0 && (
            <button
              type="button"
              onClick={() => onChange(Array.from(new Set([...value, ...users.map((u) => u.id)])))}
              className="text-blue-500 hover:underline cursor-pointer disabled:cursor-default"
            >
              Tout sélectionner
            </button>
          )}
          {value.length > 0 && (
            <button
              type="button"
              onClick={() => onChange([])}
              className="text-neutral-400 hover:underline cursor-pointer disabled:cursor-default"
            >
              Tout retirer
            </button>
          )}
        </div>
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 max-h-48 overflow-y-auto">
        {options.map((user) => {
          const checked = value.includes(user.id);
          return (
            <label
              key={user.id}
              className={`flex items-center gap-2 min-w-0 rounded-lg border px-2 py-1.5 text-xs cursor-pointer ${
                checked
                  ? "border-blue-500/50 bg-blue-500/10 text-neutral-100"
                  : "border-neutral-800 bg-neutral-900 text-neutral-300"
              }`}
            >
              <input
                type="checkbox"
                checked={checked}
                onChange={(e) =>
                  onChange(
                    e.target.checked
                      ? [...value, user.id]
                      : value.filter((id) => id !== user.id)
                  )
                }
                className="shrink-0 accent-blue-600"
              />
              <span className="min-w-0 break-words">
                {user.name}
                {user.role && (
                  <span className="block text-[10px] text-neutral-400">
                    {ROLES[user.role as keyof typeof ROLES] || user.role}
                  </span>
                )}
              </span>
            </label>
          );
        })}
      </div>
    </fieldset>
  );
}
