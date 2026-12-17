export interface RemarkEntry {
  t: string | null; // ISO datetime
  by?: string | null;
  text: string;
}

const HISTORY_PREFIX = "__REMARK_HISTORY__:";

export function parseRemarks(raw: string | null | undefined): RemarkEntry[] {
  if (!raw || !raw.trim()) return [];
  const trimmed = raw.trim();

  // New JSON format
  if (trimmed.startsWith(HISTORY_PREFIX)) {
    const json = trimmed.slice(HISTORY_PREFIX.length);
    try {
      const arr = JSON.parse(json);
      if (Array.isArray(arr)) {
        return arr
          .filter((x) => x && typeof x.text === "string" && x.text.trim())
          .map((x) => ({ t: x.t || null, by: x.by || null, text: String(x.text) }));
      }
    } catch {}
  }

  // Also accept raw JSON array format
  if (trimmed.startsWith("[") && trimmed.endsWith("]")) {
    try {
      const arr = JSON.parse(trimmed);
      if (Array.isArray(arr) && arr.every((x) => x && typeof x === "object" && "text" in x)) {
        return arr
          .filter((x) => x && typeof x.text === "string" && x.text.trim())
          .map((x) => ({ t: x.t || null, by: x.by || null, text: String(x.text) }));
      }
    } catch {}
  }

  // Legacy plain text (possibly multi-section from appointments)
  return [{ t: null, by: null, text: trimmed }];
}

export function serializeRemarks(entries: RemarkEntry[]): string {
  const clean = entries
    .filter((e) => e && e.text && e.text.trim())
    .map((e) => ({ t: e.t || null, by: e.by || null, text: e.text.trim() }));
  if (clean.length === 0) return "";
  return HISTORY_PREFIX + JSON.stringify(clean);
}

export function addRemarkEntry(
  raw: string | null | undefined,
  text: string,
  by?: string | null
): string {
  const trimmed = (text || "").trim();
  if (!trimmed) return raw || "";
  const entries = parseRemarks(raw);
  const next: RemarkEntry[] = [
    { t: new Date().toISOString(), by: by || null, text: trimmed },
    ...entries,
  ];
  return serializeRemarks(next);
}

export function getLatestRemarkText(raw: string | null | undefined): string {
  const entries = parseRemarks(raw);
  if (entries.length === 0) return "";
  return entries[0].text;
}

export function getRemarksSearchText(raw: string | null | undefined): string {
  return parseRemarks(raw)
    .map((entry) => entry.text)
    .join(" ")
    .toLowerCase();
}

export function formatRemarkDateTime(iso: string | null | undefined): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (isNaN(d.getTime())) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
