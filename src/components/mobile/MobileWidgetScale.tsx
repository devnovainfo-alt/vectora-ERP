"use client";

import { useSyncExternalStore, type CSSProperties } from "react";
import { Minus, Plus, RotateCcw } from "lucide-react";
import styles from "./MobileAgendaWidget.module.css";

const KEY = "vectora-widget-scale";
const EVENT = "vectora-widget-scale-change";

function normalize(value: unknown): number | null {
  if (value === null || value === undefined || value === "") return null;
  const n = Number(value);
  return Number.isFinite(n) && n >= 70 && n <= 130 ? Math.round(n) : null;
}

let memoryScale: number | null = null;
let memoryOnly = false;

function erpScale(): number {
  const root = document.documentElement;
  if (!root.hasAttribute("data-erp-scale")) return 100;
  return normalize(Math.round(Number(root.style.getPropertyValue("--erp-scale")) * 100)) ?? 100;
}

function snapshot(): string {
  let saved = memoryScale;
  if (!memoryOnly) {
    try {
      saved = normalize(localStorage.getItem(KEY));
    } catch {
      saved = memoryScale;
    }
  }
  const erp = erpScale();
  return `${erp}:${saved ?? erp}`;
}

function subscribe(callback: () => void) {
  const observer = new MutationObserver(callback);
  observer.observe(document.documentElement, {
    attributes: true,
    attributeFilter: ["data-erp-scale", "style"],
  });
  window.addEventListener(EVENT, callback);
  window.addEventListener("storage", callback);
  return () => {
    observer.disconnect();
    window.removeEventListener(EVENT, callback);
    window.removeEventListener("storage", callback);
  };
}

export function useMobileWidgetScale() {
  const value = useSyncExternalStore(subscribe, snapshot, () => "100:100");
  const [erp, widget] = value.split(":").map(Number);
  const containerStyle: CSSProperties | undefined =
    erp === 100 && widget === 100
      ? undefined
      : ({
          zoom: 100 / erp,
          width: "100vw",
          height: "100dvh",
          "--widget-scale": widget / 100,
        } as CSSProperties);
  return { erp, widget, containerStyle };
}

function save(value: number) {
  const next = Math.min(130, Math.max(70, Math.round(value)));
  memoryScale = next;
  try {
    localStorage.setItem(KEY, String(next));
    memoryOnly = false;
  } catch {
    memoryOnly = true;
  }
  window.dispatchEvent(new Event(EVENT));
}

export function MobileWidgetScalePanel({ id }: { id: string }) {
  const { widget } = useMobileWidgetScale();
  return (
    <div id={id} className={styles.scalePanel} role="group" aria-label="Mise à l'échelle du widget">
      <div className={styles.scaleHeading}>
        <strong>Mise à l&apos;échelle</strong>
        <output>{widget} %</output>
      </div>
      <div className={styles.scaleControls}>
        <button type="button" aria-label="Réduire l'échelle" disabled={widget <= 70} onClick={() => save(widget - 5)}>
          <Minus size={18} />
        </button>
        <input
          type="range"
          min={70}
          max={130}
          step={5}
          value={widget}
          aria-label="Échelle du widget"
          aria-valuetext={`${widget} %`}
          onChange={(event) => save(Number(event.target.value))}
        />
        <button type="button" aria-label="Augmenter l'échelle" disabled={widget >= 130} onClick={() => save(widget + 5)}>
          <Plus size={18} />
        </button>
        <button type="button" aria-label="Réinitialiser à 100 %" title="Réinitialiser à 100 %" disabled={widget === 100} onClick={() => save(100)}>
          <RotateCcw size={16} />
        </button>
      </div>
    </div>
  );
}
