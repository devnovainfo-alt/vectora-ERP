type DetailRecord = Record<string, unknown>;

function parseDetails(details?: string | null): DetailRecord {
  if (!details) return {};
  try {
    const parsed = JSON.parse(details);
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      return parsed as DetailRecord;
    }
    return { value: parsed };
  } catch {
    return { value: details };
  }
}

function text(value: unknown): string | null {
  if (typeof value === "string" && value.trim()) return value.trim();
  if (typeof value === "number") return String(value);
  return null;
}

function recordName(details: DetailRecord): string | null {
  return (
    text(details.companyName) ||
    text(details.clientName) ||
    text(details.prospectName) ||
    text(details.targetName) ||
    text(details.contactName) ||
    text(details.employeeName) ||
    text(details.name) ||
    text(details.title) ||
    text(details.invoiceNumber) ||
    text(details.filename)
  );
}

export function formatAuditSentence(input: {
  action: string;
  module?: string | null;
  details?: string | null;
  userName?: string | null;
}): string {
  const who = input.userName?.trim() || "Le système";
  const details = parseDetails(input.details);
  const target = recordName(details);
  const field = text(details.field);
  const value = text(details.value);

  switch (input.action) {
    case "LOGIN":
      return `${who} s'est connecté.`;
    case "LOGOUT":
      return `${who} s'est déconnecté.`;
    case "DATABASE_BACKUP_AUTO":
    case "DATABASE_BACKUP":
      return `${who} a créé une sauvegarde${target ? ` (${target})` : ""}.`;
    case "ATTENDANCE_CLOCK_IN":
      return `${who} a pointé son arrivée.`;
    case "ATTENDANCE_CLOCK_OUT":
      return `${who} a pointé sa sortie.`;
    case "TRANSFER_PROSPECT_TO_APPELS":
      return `${who} a transféré ${target || "un prospect"} vers les appels.`;
    case "UPDATE_FIELD":
      return `${who} a modifié ${field || "un champ"}${target ? ` de ${target}` : ""}${value ? ` : ${value}` : ""}.`;
    case "COMMUNICATION_PHONE":
    case "PHONE_CLICK":
      return `${who} a lancé un appel${target ? ` vers ${target}` : ""}.`;
    case "COMMUNICATION_WHATSAPP":
    case "WHATSAPP_CLICK":
      return `${who} a ouvert WhatsApp${target ? ` avec ${target}` : ""}.`;
    case "CREATE_CLIENT":
    case "CONVERT_TO_CLIENT":
      return `${who} a enregistré le client ${target || "nouveau"}.`;
    case "DELETE_CLIENT":
      return `${who} a supprimé le client ${target || ""}.`.trim();
    default: {
      const actionLabel = input.action.replace(/_/g, " ").toLowerCase();
      const moduleLabel = input.module ? ` (${input.module})` : "";
      return `${who} a effectué « ${actionLabel} »${target ? ` sur ${target}` : ""}${moduleLabel}.`;
    }
  }
}
