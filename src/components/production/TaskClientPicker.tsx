"use client";

import React, { useEffect, useId, useMemo, useRef, useState } from "react";
import { Check, ChevronDown, Search } from "lucide-react";

type Client = { id: string; companyName: string; brandName?: string | null };

function normalize(value: string) {
  return value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
}

function clientLabel(client: Client) {
  return `${client.companyName}${client.brandName ? ` (${client.brandName})` : ""}`;
}

export function TaskClientPicker({
  clients,
  value,
  onChange,
}: {
  clients: Client[];
  value: string;
  onChange: (id: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);
  const rootRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const listId = useId();

  const selected = clients.find((client) => client.id === value);
  const filtered = useMemo(() => {
    const terms = normalize(query).trim().split(/\s+/).filter(Boolean);
    return clients.filter((client) => {
      const text = normalize(`${client.companyName} ${client.brandName || ""}`);
      return terms.every((term) => text.includes(term));
    });
  }, [clients, query]);

  useEffect(() => {
    if (!open) return;
    inputRef.current?.focus();
    const closeOutside = (event: MouseEvent | TouchEvent) => {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener("mousedown", closeOutside);
    document.addEventListener("touchstart", closeOutside);
    return () => {
      document.removeEventListener("mousedown", closeOutside);
      document.removeEventListener("touchstart", closeOutside);
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const list = listRef.current;
    const item = list?.children[activeIndex] as HTMLElement | undefined;
    if (!list || !item) return;
    if (item.offsetTop < list.offsetTop) return;
    const top = item.offsetTop - list.offsetTop;
    if (top < list.scrollTop) list.scrollTop = top;
    else if (top + item.offsetHeight > list.scrollTop + list.clientHeight) {
      list.scrollTop = top + item.offsetHeight - list.clientHeight;
    }
  }, [activeIndex, open, filtered]);

  const choose = (id: string) => {
    onChange(id);
    setOpen(false);
    buttonRef.current?.focus();
  };

  return (
    <div
      ref={rootRef}
      className="relative min-w-0"
      onBlur={(event) => {
        if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget as Node)) {
          setOpen(false);
        }
      }}
    >
      <button
        ref={buttonRef}
        type="button"
        aria-label={`Rattaché au client : ${selected ? clientLabel(selected) : "Choisir un client"}`}
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => {
          setQuery("");
          setActiveIndex(Math.max(0, clients.findIndex((client) => client.id === value)));
          setOpen((prev) => !prev);
        }}
        className="w-full h-8 px-2.5 text-xs bg-neutral-950 border border-neutral-800 rounded-lg text-neutral-200 focus:outline-none focus:border-blue-500 cursor-pointer flex items-center justify-between gap-2"
      >
        <span className="truncate">{selected ? clientLabel(selected) : "-- Client --"}</span>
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
              aria-label="Rechercher un client"
              aria-expanded={open}
              aria-controls={listId}
              aria-autocomplete="list"
              aria-activedescendant={filtered[activeIndex] ? `${listId}-${activeIndex}` : undefined}
              value={query}
              onChange={(event) => {
                setQuery(event.target.value);
                setActiveIndex(0);
              }}
              onKeyDown={(event) => {
                if (event.key === "ArrowDown") {
                  event.preventDefault();
                  setActiveIndex((index) => Math.min(index + 1, Math.max(filtered.length - 1, 0)));
                } else if (event.key === "ArrowUp") {
                  event.preventDefault();
                  setActiveIndex((index) => Math.max(index - 1, 0));
                } else if (event.key === "Enter") {
                  event.preventDefault();
                  if (filtered[activeIndex]) choose(filtered[activeIndex].id);
                } else if (event.key === "Escape") {
                  event.preventDefault();
                  event.stopPropagation();
                  event.nativeEvent.stopImmediatePropagation();
                  setOpen(false);
                  buttonRef.current?.focus();
                }
              }}
              placeholder="Rechercher un client..."
              className="w-full h-8 pl-7 pr-2 text-xs bg-neutral-900 border border-neutral-800 rounded-lg text-neutral-100 focus:outline-none focus:border-blue-500"
            />
          </div>
          <ul ref={listRef} id={listId} role="listbox" aria-label="Clients" className="relative max-h-48 overflow-y-auto">
            {filtered.map((client, index) => (
              <li
                key={client.id}
                id={`${listId}-${index}`}
                role="option"
                aria-selected={client.id === value}
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => choose(client.id)}
                className={`flex items-center justify-between gap-2 px-2 py-1.5 rounded-md text-xs text-neutral-200 cursor-pointer hover:bg-blue-500/10 ${
                  index === activeIndex ? "bg-blue-500/10" : ""
                }`}
              >
                <span className="break-words min-w-0">{clientLabel(client)}</span>
                {client.id === value && <Check className="w-3.5 h-3.5 shrink-0 text-blue-500" />}
              </li>
            ))}
          </ul>
          {filtered.length === 0 && (
            <p role="status" className="px-2 py-2 text-xs text-neutral-400">
              Aucun client trouvé.
            </p>
          )}
        </div>
      )}
    </div>
  );
}
