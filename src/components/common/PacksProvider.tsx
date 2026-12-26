"use client";

import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import { applyPacks, type PackCatalog } from "@/lib/packs";

const PacksContext = createContext<{
  catalog: PackCatalog | null;
  setCatalog: (catalog: PackCatalog) => void;
}>({ catalog: null, setCatalog: () => {} });

export function PacksProvider({
  initialCatalog,
  children,
}: {
  initialCatalog: PackCatalog;
  children: React.ReactNode;
}) {
  const [catalog, setState] = useState(initialCatalog);
  const [previous, setPrevious] = useState(initialCatalog);
  const pathname = usePathname();
  const lastPath = useRef<string | null>(null);

  let active = catalog;
  if (previous !== initialCatalog) {
    setPrevious(initialCatalog);
    setState(initialCatalog);
    active = initialCatalog;
  }

  const setCatalog = useCallback((next: PackCatalog) => {
    applyPacks(next);
    setState(next);
  }, []);

  applyPacks(active);

  useEffect(() => {
    let cancelled = false;
    const refresh = async () => {
      try {
        const response = await fetch("/api/packs", { cache: "no-store" });
        if (!response.ok) return;
        const next = (await response.json()) as PackCatalog;
        if (!cancelled) {
          setState((current) => {
            if (JSON.stringify(current) === JSON.stringify(next)) return current;
            applyPacks(next);
            return next;
          });
        }
      } catch {
        // The last loaded catalog remains available offline.
      }
    };
    if (lastPath.current !== null && lastPath.current !== pathname) refresh();
    lastPath.current = pathname;
    window.addEventListener("focus", refresh);
    return () => {
      cancelled = true;
      window.removeEventListener("focus", refresh);
    };
  }, [pathname]);

  return (
    <PacksContext.Provider value={{ catalog: active, setCatalog }}>
      {children}
    </PacksContext.Provider>
  );
}

export function usePacks() {
  return useContext(PacksContext);
}
