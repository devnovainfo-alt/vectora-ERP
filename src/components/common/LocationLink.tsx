"use client";

import React from "react";
import { ExternalLink } from "lucide-react";
import { cn, splitTextWithLinks } from "@/lib/utils";

interface LocationLinkProps {
  location: string;
  className?: string;
  linkClassName?: string;
  showExternalIcon?: boolean;
  truncate?: boolean;
}

/**
 * Affiche un lieu / lien visio de rendez-vous en rendant automatiquement
 * toute URL détectée cliquable dans un nouvel onglet.
 */
export function LocationLink({
  location,
  className,
  linkClassName,
  showExternalIcon = false,
  truncate = false,
}: LocationLinkProps) {
  const segments = splitTextWithLinks(location);

  if (truncate && segments.length === 1 && segments[0].type === "link" && segments[0].href) {
    const seg = segments[0];
    return (
      <a
        href={seg.href}
        target="_blank"
        rel="noopener noreferrer"
        onClick={(e) => e.stopPropagation()}
        title={`Ouvrir ${seg.value}`}
        className={cn(
          "truncate text-blue-400 hover:text-blue-300 underline underline-offset-2 decoration-blue-400/50 hover:decoration-blue-300 transition-colors",
          linkClassName,
          className
        )}
      >
        {seg.value}
      </a>
    );
  }

  return (
    <span className={cn(truncate ? "truncate" : "break-words [overflow-wrap:anywhere]", className)}>
      {segments.map((seg, idx) =>
        seg.type === "link" && seg.href ? (
          <a
            key={idx}
            href={seg.href}
            target="_blank"
            rel="noopener noreferrer"
            onClick={(e) => e.stopPropagation()}
            title={`Ouvrir ${seg.value}`}
            className={cn(
              "text-blue-400 hover:text-blue-300 underline underline-offset-2 decoration-blue-400/50 hover:decoration-blue-300 transition-colors",
              !truncate && "break-all",
              linkClassName
            )}
          >
            {seg.value}
            {showExternalIcon && (
              <ExternalLink className="w-3 h-3 inline-block ml-1 -mt-0.5 align-middle shrink-0" />
            )}
          </a>
        ) : (
          <React.Fragment key={idx}>{seg.value}</React.Fragment>
        )
      )}
    </span>
  );
}
