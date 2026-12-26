export type SettingsTabKey =
  | "ATTENDANCE"
  | "USERS"
  | "DIRECTION"
  | "COMMISSIONS"
  | "NOTIFICATIONS"
  | "AGENCY"
  | "AUDIT"
  | "BACKUP"
  | "UPDATES";

export interface SettingsSectionMeta {
  slug: string;
  tab: SettingsTabKey;
  label: string;
  title: string;
  description: string;
}

export const SETTINGS_SECTIONS: SettingsSectionMeta[] = [
  {
    slug: "pointages",
    tab: "ATTENDANCE",
    label: "Pointages & Émargement",
    title: "Pointages & Émargement",
    description: "Registre quotidien des présences, retards, absences et exports de pointage.",
  },
  {
    slug: "roles-permissions",
    tab: "USERS",
    label: "Rôles & Permissions",
    title: "Rôles, Utilisateurs & Permissions",
    description: "Administration des comptes RBAC, accès collaborateurs et validation des inscriptions.",
  },
  {
    slug: "direction",
    tab: "DIRECTION",
    label: "Direction principale",
    title: "Direction principale",
    description: "Configuration des profils de direction, pages autorisées, accès rapides et participants.",
  },
  {
    slug: "commissions",
    tab: "COMMISSIONS",
    label: "Barèmes de Commissions",
    title: "Barèmes de Commissions",
    description: "Gestion des règles et taux de commissions commerciales.",
  },
  {
    slug: "notifications",
    tab: "NOTIFICATIONS",
    label: "Notifications & Emails",
    title: "Notifications & Routage E-mail",
    description: "Routage automatique des notifications e-mail par rôle et type d'événement.",
  },
  {
    slug: "agence",
    tab: "AGENCY",
    label: "Configuration Agence",
    title: "Identité Agence & RIB",
    description: "Coordonnées officielles de l'agence, fiscalité par défaut et informations de paiement.",
  },
  {
    slug: "audit",
    tab: "AUDIT",
    label: "Journal d'Audit",
    title: "Journal d'Activité & Audit",
    description: "Historique complet et traçabilité des actions effectuées sur la plateforme.",
  },
  {
    slug: "sauvegardes",
    tab: "BACKUP",
    label: "Sauvegardes DB",
    title: "Sauvegardes Base de Données",
    description: "Export, planification et gestion des sauvegardes de la base de données.",
  },
  {
    slug: "mises-a-jour",
    tab: "UPDATES",
    label: "Mises à jour",
    title: "Mises à jour & Déploiement",
    description: "Suivi des versions, notes de mise à jour et déploiements système.",
  },
];

export const SETTINGS_BY_SLUG: Record<string, SettingsSectionMeta> = Object.fromEntries(
  SETTINGS_SECTIONS.map((s) => [s.slug, s])
);

export const SETTINGS_SLUG_BY_TAB: Record<SettingsTabKey, string> = Object.fromEntries(
  SETTINGS_SECTIONS.map((s) => [s.tab, s.slug])
) as Record<SettingsTabKey, string>;

export function getSettingsHrefByTab(tab?: string | null): string {
  const key = (tab || "ATTENDANCE").toUpperCase() as SettingsTabKey;
  const slug = SETTINGS_SLUG_BY_TAB[key] || "pointages";
  return `/parametres/${slug}`;
}
