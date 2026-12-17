export type NotificationCategory =
  | "APPOINTMENT"
  | "CLIENT"
  | "TASK"
  | "ATTENDANCE"
  | "STATS"
  | "MONTHLY_OBJECTIVES"
  | "PAYMENT"
  | "FOLLOWUP"
  | "CALL"
  | "SYSTEM";

export const NOTIFICATION_CATEGORY_LABELS: Record<NotificationCategory, string> = {
  APPOINTMENT: "Rendez-vous",
  CLIENT: "Nouveaux clients",
  TASK: "Tâches / Production",
  ATTENDANCE: "Pointages / Présences",
  STATS: "Statistiques & rapports",
  MONTHLY_OBJECTIVES: "Objectifs début de mois",
  PAYMENT: "Paiements & facturation",
  FOLLOWUP: "Relances clients",
  CALL: "Appels commerciaux",
  SYSTEM: "Système / Alertes importantes",
};

export const ROLE_NOTIFICATION_DEFAULTS: Record<string, NotificationCategory[]> = {
  ADMIN: [
    "APPOINTMENT",
    "CLIENT",
    "TASK",
    "ATTENDANCE",
    "STATS",
    "MONTHLY_OBJECTIVES",
    "PAYMENT",
    "FOLLOWUP",
    "CALL",
    "SYSTEM",
  ],
  SALES_DIRECTOR: [
    "APPOINTMENT",
    "CLIENT",
    "STATS",
    "MONTHLY_OBJECTIVES",
    "PAYMENT",
    "FOLLOWUP",
    "CALL",
  ],
  SALES_REP: ["APPOINTMENT", "CLIENT", "FOLLOWUP", "CALL", "MONTHLY_OBJECTIVES"],
  TECH_LEAD: ["TASK", "APPOINTMENT", "MONTHLY_OBJECTIVES", "STATS"],
  DEVELOPER: ["TASK", "MONTHLY_OBJECTIVES"],
  DESIGNER: ["TASK", "MONTHLY_OBJECTIVES"],
  VIDEO_EDITOR: ["TASK", "MONTHLY_OBJECTIVES"],
  ACCOUNTANT: ["PAYMENT", "STATS", "MONTHLY_OBJECTIVES", "CLIENT"],
  HR: ["ATTENDANCE", "STATS", "MONTHLY_OBJECTIVES", "SYSTEM"],
};

export const DEFAULT_NOTIFICATION_ROUTING_EMAILS = [
  "zidanesidahmed18@gmail.com",
  "toufikzidane325@gmail.com",
];
