"use client";

import React, { createContext, useContext, useEffect, useMemo, useState } from "react";

interface BreadcrumbLabelContextValue {
  label: string | null;
  setLabel: (label: string | null) => void;
}

const BreadcrumbLabelContext = createContext<BreadcrumbLabelContextValue>({
  label: null,
  setLabel: () => {},
});

export function BreadcrumbLabelProvider({ children }: { children: React.ReactNode }) {
  const [label, setLabel] = useState<string | null>(null);
  const value = useMemo(() => ({ label, setLabel }), [label]);
  return <BreadcrumbLabelContext.Provider value={value}>{children}</BreadcrumbLabelContext.Provider>;
}

export function useBreadcrumbLabel() {
  return useContext(BreadcrumbLabelContext);
}

export function SetBreadcrumbLabel({ label }: { label: string }) {
  const { setLabel } = useBreadcrumbLabel();
  useEffect(() => {
    setLabel(label);
    return () => setLabel(null);
  }, [label, setLabel]);
  return null;
}
