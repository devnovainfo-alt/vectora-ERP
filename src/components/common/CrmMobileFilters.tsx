"use client";

import React, { useState } from "react";
import { SlidersHorizontal } from "lucide-react";

export function CrmMobileFilters({
  children,
  activeCount = 0,
}: {
  children: React.ReactNode;
  activeCount?: number;
}) {
  const [open, setOpen] = useState(false);

  return (
    <div className="space-y-2">
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        className="md:hidden inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-neutral-900 border border-neutral-800 text-xs font-semibold text-neutral-200"
      >
        <SlidersHorizontal className="w-3.5 h-3.5" />
        Filtres
        {activeCount > 0 && (
          <span className="min-w-4 h-4 px-1 rounded-full bg-blue-500 text-neutral-950 text-[10px] font-extrabold flex items-center justify-center">
            {activeCount}
          </span>
        )}
      </button>
      <div className={open ? "block" : "hidden md:block"}>{children}</div>
    </div>
  );
}
