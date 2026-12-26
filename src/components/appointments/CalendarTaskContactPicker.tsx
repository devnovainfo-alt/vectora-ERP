"use client";

import React, { useEffect, useId, useMemo, useRef, useState } from "react";
import { Check, ChevronDown, Search } from "lucide-react";

export type TaskContact = {
  id: string;
  companyName: string;
  kind: "client" | "prospect";
  phone?: string;
};

function normalize(value: string) {
  return value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
}

function keyOf(contact: TaskContact) {
  return `${contact.kind}:${contact.id}`;
}

export function CalendarTaskContactPicker({
  clients,
  value,
  onChange,
}: {
  clients: { id: string; companyName: string }[];
  value: TaskContact | null;
  onChange: (contact: TaskContact) => void;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<"all" | "client" | "prospect">("all");
  const [prospects, setProspects] = useState<TaskContact[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const [retry, setRetry] = useState(0);
  const rootRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const listId = useId();

  useEffect(() => {
    if (!open) return;
    inputRef.current?.focus();
    const closeOutside = (event: MouseEvent | TouchEvent) => {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", closeOutside);
    document.addEventListener("touchstart", closeOutside);
    return () => {
      document.removeEventListener("mousedown", closeOutside);
      document.removeEventListener("touchstart", closeOutside);
    };
  }, [open]);

  useEffect(() => {
    if (!open || filter === "client") {
      setLoading(false);
      return;
    }
    let cancelled = false;
    const controller = new AbortController();
    setLoading(true);
    setError(false);
    setProspects([]);
    const timer = window.setTimeout(async () => {
      try {
        // A GET request avoids waiting behind queued server actions.
        const response = await fetch(`/api/task-prospects?q=${encodeURIComponent(query)}`, {
          cache: "no-store",
          signal: controller.signal,
        });
        if (!response.ok) throw new Error("Impossible de charger les prospects.");
        const result: { items: { id: string; companyName: string; phone: string }[] } = await response.json();
        if (!cancelled) {
          setProspects(result.items.map((p) => ({
            id: p.id,
            companyName: p.companyName,
            phone: p.phone,
            kind: "prospect" as const,
          })));
        }
      } catch {
        if (!cancelled) setError(true);
      } finally {
        if (!cancelled) setLoading(false);
      }
    }, query ? 250 : 0);
    return () => {
      cancelled = true;
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [open, query, filter, retry]);

  const options = useMemo(() => {
    const terms = normalize(query).trim().split(/\s+/).filter(Boolean);
    const matchingClients: TaskContact[] = filter === "prospect" ? [] : clients
      .filter((client) => terms.every((term) => normalize(client.companyName).includes(term)))
      .map((client) => ({ ...client, kind: "client" as const }));
    return [...matchingClients, ...(filter === "client" ? [] : prospects)];
  }, [clients, prospects, query, filter]);

  useEffect(() => {
    if (!open) return;
    document.getElementById(`${listId}-${activeIndex}`)?.scrollIntoView({ block: "nearest" });
  }, [activeIndex, open, listId]);

  const choose = (contact: TaskContact) => {
    onChange(contact);
    setOpen(false);
    buttonRef.current?.focus();
  };

  return (
    <div
      ref={rootRef}
      className="relative min-w-0"
      onBlur={(event) => {
        if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget as Node)) setOpen(false);
      }}
    >
      <button
        ref={buttonRef}
        type="button"
        aria-label={`Client / Prospect : ${value ? value.companyName : "Choisir un client ou un prospect"}`}
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => {
          setQuery("");
          setActiveIndex(0);
          setOpen((prev) => !prev);
        }}
        className="w-full min-h-8 px-2.5 py-1.5 text-xs bg-neutral-950 border border-neutral-800 rounded-lg text-neutral-200 focus:outline-none focus:border-blue-500 cursor-pointer flex items-center justify-between gap-2"
      >
        <span className="truncate">
          {value ? `${value.companyName} (${value.kind === "prospect" ? "Prospect" : "Client"})` : "-- Client / Prospect --"}
        </span>
        <ChevronDown className="w-3.5 h-3.5 shrink-0 text-neutral-400" />
      </button>

      {open && (
        <div className="mt-1 rounded-lg border border-neutral-800 bg-neutral-950 p-1.5 space-y-1.5">
          <div className="relative">
            <Search className="absolute left-2 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-neutral-400 pointer-events-none" />
            <input
              ref={inputRef}
              type="search"
              role="combobox"
              aria-label="Rechercher un client ou un prospect"
              aria-expanded={open}
              aria-controls={listId}
              aria-autocomplete="list"
              aria-activedescendant={options[activeIndex] ? `${listId}-${activeIndex}` : undefined}
              value={query}
              onChange={(event) => {
                setQuery(event.target.value);
                setActiveIndex(0);
              }}
              onKeyDown={(event) => {
                if (event.key === "ArrowDown") {
                  event.preventDefault();
                  setActiveIndex((index) => Math.min(index + 1, Math.max(options.length - 1, 0)));
                } else if (event.key === "ArrowUp") {
                  event.preventDefault();
                  setActiveIndex((index) => Math.max(index - 1, 0));
                } else if (event.key === "Enter") {
                  event.preventDefault();
                  if (options[activeIndex]) choose(options[activeIndex]);
                } else if (event.key === "Escape") {
                  event.preventDefault();
                  event.stopPropagation();
                  event.nativeEvent.stopImmediatePropagation();
                  setOpen(false);
                  buttonRef.current?.focus();
                }
              }}
              placeholder="Rechercher un client ou un prospect..."
              className="w-full h-8 pl-7 pr-2 text-xs bg-neutral-900 border border-neutral-800 rounded-lg text-neutral-100 focus:outline-none focus:border-blue-500"
            />
          </div>
          <div className="flex flex-wrap gap-1" aria-label="Filtrer les contacts">
            {([
              ["all", "Tous"],
              ["client", "Clients"],
              ["prospect", "Prospects"],
            ] as const).map(([id, label]) => (
              <button
                key={id}
                type="button"
                aria-pressed={filter === id}
                onClick={() => {
                  setFilter(id);
                  setActiveIndex(0);
                }}
                className={`px-2.5 py-1 rounded-md text-xs cursor-pointer ${
                  filter === id ? "bg-blue-600 text-white" : "text-neutral-300 hover:bg-blue-500/10"
                }`}
              >
                {label}
              </button>
            ))}
          </div>
          <ul id={listId} role="listbox" aria-label="Clients et prospects" className="relative max-h-52 overflow-y-auto">
            {options.map((contact, index) => {
              const selected = value && keyOf(value) === keyOf(contact);
              return (
                <li
                  key={keyOf(contact)}
                  id={`${listId}-${index}`}
                  role="option"
                  aria-selected={Boolean(selected)}
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => choose(contact)}
                  className={`flex items-center justify-between gap-2 px-2 py-1.5 rounded-md text-xs text-neutral-200 cursor-pointer hover:bg-blue-500/10 ${
                    index === activeIndex ? "bg-blue-500/10" : ""
                  }`}
                >
                  <span className="break-words min-w-0">
                    {contact.companyName}
                    {contact.kind === "prospect" && contact.phone && (
                      <span className="ml-1.5 text-neutral-400">{contact.phone}</span>
                    )}
                  </span>
                  <span className="flex items-center gap-1.5 shrink-0">
                    <span className={`px-1.5 py-0.5 rounded text-[10px] font-semibold ${
                      contact.kind === "prospect"
                        ? "bg-emerald-500/15 text-emerald-500"
                        : "bg-blue-500/15 text-blue-500"
                    }`}>
                      {contact.kind === "prospect" ? "Prospect" : "Client"}
                    </span>
                    {selected && <Check className="w-3.5 h-3.5 text-blue-500" />}
                  </span>
                </li>
              );
            })}
          </ul>
          {loading && <p role="status" className="px-2 py-1 text-xs text-neutral-400">Chargement des prospects...</p>}
          {error && (
            <p role="alert" className="px-2 py-1 text-xs text-rose-400">
              Impossible de charger les prospects.{" "}
              <button type="button" className="underline cursor-pointer" onClick={() => setRetry((n) => n + 1)}>
                Réessayer
              </button>
            </p>
          )}
          {!loading && !error && options.length === 0 && (
            <p role="status" className="px-2 py-2 text-xs text-neutral-400">Aucun client ou prospect trouvé.</p>
          )}
          {!loading && filter !== "client" && prospects.length === 60 && (
            <p className="px-2 py-1 text-[11px] text-neutral-400">Saisissez un nom ou un téléphone pour trouver d&apos;autres prospects.</p>
          )}
        </div>
      )}
    </div>
  );
}
