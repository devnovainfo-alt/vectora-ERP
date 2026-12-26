"use client";

import React from "react";
import {
  setCachedOutreachTemplates,
  type OutreachTemplates,
} from "@/lib/outreach-templates";

export function OutreachTemplatesProvider({
  templates,
  children,
}: {
  templates: OutreachTemplates;
  children: React.ReactNode;
}) {
  setCachedOutreachTemplates(templates);
  return <>{children}</>;
}
