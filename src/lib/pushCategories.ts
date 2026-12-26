export const PUSH_CATEGORIES = [
  { key: "tasks", label: "Tâches et publications" },
  { key: "appointments", label: "Rendez-vous et relances" },
  { key: "chat", label: "Messages du chat" },
  { key: "other", label: "Autres notifications" },
] as const;

export type PushCategory = (typeof PUSH_CATEGORIES)[number]["key"];

export function pushCategory(type: string): PushCategory {
  const t = (type || "").toUpperCase();
  if (t.includes("CHAT")) return "chat";
  if (t.includes("APPOINTMENT") || t.includes("FOLLOWUP") || t.includes("CALL")) return "appointments";
  if (t.includes("TASK") || t.includes("WEEKLY") || t.includes("CONTENT")) return "tasks";
  return "other";
}
