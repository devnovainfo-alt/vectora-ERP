export type RelancesProspect = {
  id: string;
  companyName: string;
  contactName: string | null;
  phone: string;
  sector: string;
  wilaya: string;
  address?: string | null;
  notes?: string | null;
  response?: string | null;
  rawState?: string | null;
  callStatus?: string | null;
  status?: string;
};

export type RelancesClient = {
  id: string;
  companyName: string;
  contactName: string | null;
  phone: string;
  sector: string;
  wilaya?: string | null;
  address?: string | null;
  notes?: string | null;
  status?: string;
};

export type RelancesAppointment = {
  id: string;
  title: string;
  type: string;
  status: string;
  startTime: Date | string;
  location?: string | null;
};

export type RelancesUser = {
  id: string;
  name: string;
};

export type RelancesFollowUpRow = {
  id: string;
  prospectId: string | null;
  clientId: string | null;
  appointmentId: string | null;
  userId: string;
  stepNumber: number;
  sourceType: string | null;
  delayLabel: string | null;
  scheduledAt: Date | string;
  status: string;
  notes: string | null;
  completedAt: Date | string | null;
};

export type RelancesPageData = {
  followUps: RelancesFollowUpRow[];
  prospects: RelancesProspect[];
  clients: RelancesClient[];
  appointments: RelancesAppointment[];
  users: RelancesUser[];
};

export type ExpandedRelancesFollowUp = RelancesFollowUpRow & {
  prospect: RelancesProspect | null;
  client: RelancesClient | null;
  appointment: RelancesAppointment | null;
  user: RelancesUser;
};

export function expandRelancesPageData(data: RelancesPageData): ExpandedRelancesFollowUp[] {
  const prospects = new Map(data.prospects.map((prospect) => [prospect.id, prospect]));
  const clients = new Map(data.clients.map((client) => [client.id, client]));
  const appointments = new Map(data.appointments.map((appointment) => [appointment.id, appointment]));
  const users = new Map(data.users.map((user) => [user.id, user]));

  return data.followUps.map((followUp) => ({
    ...followUp,
    prospect: followUp.prospectId ? prospects.get(followUp.prospectId) || null : null,
    client: followUp.clientId ? clients.get(followUp.clientId) || null : null,
    appointment: followUp.appointmentId ? appointments.get(followUp.appointmentId) || null : null,
    user: users.get(followUp.userId) || { id: followUp.userId, name: "" },
  }));
}
