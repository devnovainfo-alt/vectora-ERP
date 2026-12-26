export const COMMERCIAL_CONTACT_CHANNELS = ["Téléphone", "WhatsApp", "E-mail", "Visite"] as const;

export interface CalendarCommercialContactItem {
  id: string;
  name: string;
  phone: string | null;
  channel: string;
  scheduledAt: string;
  assignedToId: string;
  assignedToName: string;
  notes: string | null;
  completed: boolean;
}

export interface CommercialContactTarget {
  kind: "client" | "prospect";
  id: string;
  name: string;
  phone: string;
}
