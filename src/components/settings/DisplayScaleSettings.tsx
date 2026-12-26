"use client";

import React, { useEffect, useState } from "react";
import { Minus, Plus, RotateCcw, Scan } from "lucide-react";

const STORAGE_KEY = "vectora-ui-scale";
const EVENT = "vectora-ui-scale-change";
const MIN = 70;
const MAX = 130;
const PRESETS = [70, 80, 90, 100, 110, 120, 130];

function normalize(value: unknown): number {
  const n = Number(value);
  if (!Number.isFinite(n) || n < MIN || n > MAX) return 100;
  return Math.round(n);
}

function apply(value: number) {
  const root = document.documentElement;
  if (value === 100) {
    root.removeAttribute("data-erp-scale");
    root.style.removeProperty("--erp-scale");
  } else {
    root.style.setProperty("--erp-scale", String(value / 100));
    root.setAttribute("data-erp-scale", value > 100 ? "enlarged" : "custom");
  }
}

function read(): number {
  const root = document.documentElement;
  if (!root.hasAttribute("data-erp-scale")) return 100;
  return normalize(Math.round(Number(root.style.getPropertyValue("--erp-scale")) * 100));
}

export function DisplayScaleSettings() {
  const [scale, setScale] = useState(100);

  useEffect(() => {
    const sync = () => setScale(read());
    sync();
    window.addEventListener(EVENT, sync);
    window.addEventListener("storage", syncStorage);
    function syncStorage(e: StorageEvent) {
      if (e.key !== STORAGE_KEY && e.key !== null) return;
      apply(normalize(e.newValue ?? 100));
      sync();
    }
    return () => {
      window.removeEventListener(EVENT, sync);
      window.removeEventListener("storage", syncStorage);
    };
  }, []);

  const change = (value: number) => {
    const next = Math.min(MAX, Math.max(MIN, Math.round(value)));
    apply(next);
    try {
      localStorage.setItem(STORAGE_KEY, String(next));
    } catch {}
    setScale(next);
    window.dispatchEvent(new Event(EVENT));
  };

  return (
    <section className="bg-neutral-900/70 border border-neutral-800 rounded-2xl p-4 sm:p-6 space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-3">
          <div className="p-2 rounded-xl bg-indigo-500/10 text-indigo-400">
            <Scan className="w-5 h-5" />
          </div>
          <div>
            <h2 className="font-bold text-neutral-100 text-base">Mise à l&apos;échelle de l&apos;ERP</h2>
            <p className="text-sm text-neutral-400 mt-1">
              Ajustez la taille des textes, des menus, des tableaux et des fenêtres sur toutes les pages.
            </p>
          </div>
        </div>
        <output htmlFor="erp-scale-range" className="text-2xl font-bold text-indigo-400 tabular-nums">
          {scale} %
        </output>
      </div>

      <div className="flex items-center gap-3">
        <button
          type="button"
          onClick={() => change(scale - 5)}
          disabled={scale <= MIN}
          aria-label="Réduire l'échelle"
          className="h-10 w-10 shrink-0 rounded-xl border border-neutral-700 bg-neutral-950 flex items-center justify-center text-neutral-100 cursor-pointer disabled:opacity-40 disabled:cursor-default"
        >
          <Minus className="w-4 h-4" />
        </button>
        <input
          id="erp-scale-range"
          type="range"
          min={MIN}
          max={MAX}
          step={5}
          value={scale}
          onChange={(e) => change(Number(e.target.value))}
          aria-label="Échelle de l'interface"
          aria-valuetext={`${scale} %`}
          className="w-full min-w-0 cursor-pointer"
        />
        <button
          type="button"
          onClick={() => change(scale + 5)}
          disabled={scale >= MAX}
          aria-label="Augmenter l'échelle"
          className="h-10 w-10 shrink-0 rounded-xl border border-neutral-700 bg-neutral-950 flex items-center justify-center text-neutral-100 cursor-pointer disabled:opacity-40 disabled:cursor-default"
        >
          <Plus className="w-4 h-4" />
        </button>
      </div>

      <div className="flex flex-wrap gap-2">
        {PRESETS.map((preset) => (
          <button
            key={preset}
            type="button"
            onClick={() => change(preset)}
            aria-pressed={scale === preset}
            className={`px-3.5 py-2 rounded-xl border text-sm font-semibold cursor-pointer transition-colors ${
              scale === preset
                ? "bg-indigo-600 border-indigo-600 text-white"
                : "bg-neutral-950 border-neutral-700 text-neutral-200 hover:border-indigo-400"
            }`}
          >
            {preset} %
          </button>
        ))}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 pt-4 border-t border-neutral-800">
        <p className="text-xs text-neutral-400">
          Le changement est immédiat et enregistré automatiquement sur cet appareil.
        </p>
        <button
          type="button"
          onClick={() => change(100)}
          disabled={scale === 100}
          className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl border border-neutral-700 text-sm font-medium text-neutral-200 cursor-pointer disabled:opacity-40 disabled:cursor-default"
        >
          <RotateCcw className="w-4 h-4" />
          Réinitialiser à 100 %
        </button>
      </div>
    </section>
  );
}
