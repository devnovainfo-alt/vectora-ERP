"use client";

import React from "react";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { ChevronRight, Home } from "lucide-react";
import { useBreadcrumbLabel } from "./BreadcrumbLabel";

interface RouteMapItem {
  label: string;
  parent?: { label: string; href: string };
}

const ROUTE_LABELS: Record<string, RouteMapItem> = {
  "/dashboard": { label: "Tableau de Bord" },
  "/chat": { label: "Chat Équipe", parent: { label: "Principal", href: "/dashboard" } },
  "/assistant-ia": { label: "Assistant IA", parent: { label: "Principal", href: "/dashboard" } },
  
  // Commercial & CRM
  "/base-prospects": { label: "Base Prospects", parent: { label: "Opérations", href: "/dashboard" } },
  "/prospection": { label: "Prospection Directe", parent: { label: "Opérations", href: "/base-prospects" } },
  "/appels": { label: "Journal des Appels", parent: { label: "Opérations", href: "/base-prospects" } },
  "/rendez-vous": { label: "Rendez-vous", parent: { label: "Opérations", href: "/base-prospects" } },
  "/relances": { label: "Relances", parent: { label: "Opérations", href: "/base-prospects" } },
  "/clients": { label: "Clients", parent: { label: "Production & Clients", href: "/clients" } },
  "/direction/google-maps": { label: "Import Google Maps", parent: { label: "Opérations", href: "/base-prospects" } },

  // Production
  "/projets": { label: "Projets Web & Mobile", parent: { label: "Projets Web & Mobile", href: "/projets" } },
  "/abonnements": { label: "Abonnements", parent: { label: "Production & Clients", href: "/clients" } },
  "/production": { label: "Kanban Production", parent: { label: "Production & Clients", href: "/production" } },
  "/production-commerciale": { label: "Production Commerciale", parent: { label: "Production & Clients", href: "/production-commerciale" } },
  "/calendrier-technicien": { label: "Calendrier Tâches", parent: { label: "Production & Clients", href: "/calendrier-technicien" } },
  "/calendrier-commercial": { label: "Calendrier Commercial", parent: { label: "Production & Clients", href: "/calendrier-commercial" } },
  "/documents": { label: "Documents & Fichiers", parent: { label: "Production & Clients", href: "/documents" } },

  // Finance
  "/finance": { label: "Trésorerie & Finance", parent: { label: "Finance & Achats", href: "/finance" } },
  "/facturation": { label: "Facturation", parent: { label: "Finance & Achats", href: "/finance" } },
  "/rentabilite": { label: "Rentabilité", parent: { label: "Finance & Achats", href: "/finance" } },

  // RH & Collaborateurs
  "/collaborateurs": { label: "Collaborateurs & Inscriptions", parent: { label: "Gestion", href: "/dashboard" } },
  "/rh": { label: "Ressources Humaines & Paie", parent: { label: "Gestion", href: "/dashboard" } },
  "/equipes": { label: "Équipes & Départements", parent: { label: "RH", href: "/rh" } },
  "/activites": { label: "Activités Collaborateurs", parent: { label: "RH", href: "/rh" } },

  // Achats
  "/fournisseurs": { label: "Fournisseurs", parent: { label: "Finance & Achats", href: "/achats" } },
  "/achats": { label: "Bons de Commande & Achats", parent: { label: "Finance & Achats", href: "/achats" } },
  "/stocks": { label: "Stocks", parent: { label: "Finance & Achats", href: "/achats" } },

  // Système
  "/reporting": { label: "Rapports & Statistiques", parent: { label: "Analytique", href: "/dashboard" } },
  "/parametres": { label: "Paramètres Système", parent: { label: "Paramètres", href: "/parametres/pointages" } },
  "/parametres/pointages": { label: "Pointages & Émargement", parent: { label: "Paramètres", href: "/parametres/pointages" } },
  "/parametres/roles-permissions": { label: "Rôles & Permissions", parent: { label: "Paramètres", href: "/parametres/pointages" } },
  "/parametres/direction": { label: "Direction principale", parent: { label: "Paramètres", href: "/parametres/pointages" } },
  "/parametres/commissions": { label: "Barèmes de Commissions", parent: { label: "Paramètres", href: "/parametres/pointages" } },
  "/parametres/notifications": { label: "Notifications & Emails", parent: { label: "Paramètres", href: "/parametres/pointages" } },
  "/parametres/agence": { label: "Configuration Agence", parent: { label: "Paramètres", href: "/parametres/pointages" } },
  "/parametres/audit": { label: "Journal d'Audit", parent: { label: "Paramètres", href: "/parametres/pointages" } },
  "/parametres/sauvegardes": { label: "Sauvegardes DB", parent: { label: "Paramètres", href: "/parametres/pointages" } },
  "/parametres/mises-a-jour": { label: "Mises à jour", parent: { label: "Paramètres", href: "/parametres/pointages" } },
};

const TAB_LABELS: Record<string, string> = {
  REQUESTS: "Demandes d'inscription",
  COLLABORATORS: "Tous les collaborateurs",
  USERS: "Utilisateurs & Permissions",
  ATTENDANCE: "Pointage & Présences",
  COMMISSIONS: "Règles de Commissions",
  AGENCY: "Configuration Agence",
  AUDIT: "Journal d'Activité / Audit",
  UPDATES: "Mises à jour & Déploiements",
  BACKUP: "Sauvegardes Base de Données",
};

export function Breadcrumb() {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const tab = searchParams?.get("tab");
  const { label: dynamicLabel } = useBreadcrumbLabel();
  const clientDetail = pathname.startsWith("/clients/") && pathname !== "/clients";

  // Route matching
  const route = clientDetail
    ? { label: dynamicLabel || "Fiche client", parent: { label: "Clients", href: "/clients" } }
    : ROUTE_LABELS[pathname] || {
        label:
          pathname
            .split("/")
            .filter(Boolean)
            .pop()
            ?.replace(/-/g, " ")
            ?.replace(/\b\w/g, (c) => c.toUpperCase()) || "Page",
      };

  const subLabel = tab && TAB_LABELS[tab] ? TAB_LABELS[tab] : null;

  return (
    <nav
      aria-label="Breadcrumb"
      className="hidden lg:flex items-center gap-1.5 text-xs text-neutral-400 select-none min-w-0 truncate"
    >
      <Link
        href="/dashboard"
        className="breadcrumb-root-icon flex items-center gap-1 hover:text-white transition-colors shrink-0"
        title="Retour au Dashboard"
      >
        <Home className="w-3.5 h-3.5 text-neutral-400" />
      </Link>

      <ChevronRight className="breadcrumb-separator w-3 h-3 text-neutral-500 shrink-0" />

      {route.parent && (
        <>
          <Link
            href={route.parent.href}
            className="breadcrumb-link text-neutral-600 dark:text-neutral-400 hover:text-neutral-900 dark:hover:text-white transition-colors truncate max-w-[120px]"
          >
            {route.parent.label}
          </Link>
          <ChevronRight className="breadcrumb-separator w-3 h-3 text-neutral-400 dark:text-neutral-500 shrink-0" />
        </>
      )}

      <span className="breadcrumb-current font-bold text-neutral-900 dark:text-white truncate max-w-[170px]">
        {route.label}
      </span>

      {subLabel && (
        <>
          <ChevronRight className="breadcrumb-separator w-3 h-3 text-neutral-500 shrink-0" />
          <span className="px-1.5 py-0.5 rounded bg-blue-500/15 text-blue-300 font-semibold text-[11px] border border-blue-500/30 truncate max-w-[180px]">
            {subLabel}
          </span>
        </>
      )}
    </nav>
  );
}
