// Client-safe CRM rules: CSV parse/serialize, import mapping + dedupe, stage analytics.
import { STATUSES } from "./prospectiq";
import { normalizeDomain, normalizeName } from "./lead-quality";

export const OUTCOMES = ["won", "lost", "no_decision"] as const;
export const TASK_KINDS = ["call", "email", "meeting_prep", "handoff", "other"] as const;

/** RFC 4180 CSV parser (quotes, escaped quotes, CRLF, newlines in quotes). */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let q = false;
  const s = text.replace(/^\uFEFF/, "");
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (q) {
      if (c === '"') {
        if (s[i + 1] === '"') { cell += '"'; i++; } else q = false;
      } else cell += c;
    } else if (c === '"') q = true;
    else if (c === ",") { row.push(cell); cell = ""; }
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && s[i + 1] === "\n") i++;
      row.push(cell); cell = "";
      if (row.some((v) => v.trim() !== "")) rows.push(row);
      row = [];
    } else cell += c;
  }
  row.push(cell);
  if (row.some((v) => v.trim() !== "")) rows.push(row);
  return rows;
}

/** Escapes a value; neutralises spreadsheet formula injection. */
export function csvCell(v: unknown): string {
  let s = v == null ? "" : String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function toCsv(headers: string[], rows: unknown[][]): string {
  return [headers, ...rows].map((r) => r.map(csvCell).join(",")).join("\r\n");
}

export const IMPORT_FIELDS = [
  "rover_id", "business_name", "industry", "website", "city", "country", "status",
  "next_action", "next_action_due", "owner_label", "tags", "custom_fields", "contact_name", "contact_title",
  "contact_email", "contact_phone", "contact_linkedin", "deal_title", "deal_value", "deal_currency",
] as const;
export type ImportField = (typeof IMPORT_FIELDS)[number];

const ALIASES: Record<ImportField, string[]> = {
  rover_id: ["rover id", "id"],
  business_name: ["business", "business name", "company", "company name", "name"],
  industry: ["industry"],
  website: ["website", "url", "domain"],
  city: ["city"],
  country: ["country"],
  status: ["status", "stage"],
  next_action: ["next action"],
  next_action_due: ["next action due", "due", "due date"],
  owner_label: ["owner"],
  tags: ["tags", "tag list"],
  custom_fields: ["custom fields", "custom fields json"],
  contact_name: ["contact", "contact name"],
  contact_title: ["contact title", "title", "job title"],
  contact_email: ["contact email", "email"],
  contact_phone: ["contact phone", "phone"],
  contact_linkedin: ["contact linkedin", "linkedin"],
  deal_title: ["deal", "deal title"],
  deal_value: ["deal value", "value"],
  deal_currency: ["currency", "deal currency"],
};

export function guessMapping(headers: string[]): Partial<Record<ImportField, number>> {
  const m: Partial<Record<ImportField, number>> = {};
  const norm = headers.map((h) => h.trim().toLowerCase().replace(/[_-]+/g, " "));
  for (const f of IMPORT_FIELDS) {
    const idx = norm.findIndex((h) => h === f.replace(/_/g, " ") || ALIASES[f].includes(h));
    if (idx >= 0 && !Object.values(m).includes(idx)) m[f] = idx;
  }
  return m;
}

export type ImportRow = Partial<Record<ImportField, string>>;
export type RowIssue = { row: number; message: string };
export type CsvDuplicateAction = "skip" | "merge" | "create";

/** Every existing-account match needs an explicit import decision; merge remains the safe default. */
export function csvDuplicateAction(decisions: Record<string, CsvDuplicateAction>, key: string): CsvDuplicateAction {
  return decisions[key] ?? "merge";
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function mapRows(rows: string[][], mapping: Partial<Record<ImportField, number>>) {
  const out: ImportRow[] = [];
  const issues: RowIssue[] = [];
  rows.forEach((r, i) => {
    const row: ImportRow = {};
    for (const [f, idx] of Object.entries(mapping)) {
      const v = idx == null ? "" : (r[idx] ?? "").trim().replace(/^'(?=[=+\-@])/, "");
      if (v) row[f as ImportField] = v.slice(0, 2000);
    }
    const n = i + 2;
    if (!row.business_name) { issues.push({ row: n, message: "Missing business name" }); return; }
    if (row.rover_id && !UUID.test(row.rover_id)) delete row.rover_id;
    if (row.status && !(STATUSES as readonly string[]).includes(row.status)) {
      issues.push({ row: n, message: `Unknown stage "${row.status}" — kept current stage` });
      delete row.status;
    }
    if (row.contact_email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(row.contact_email)) {
      issues.push({ row: n, message: "Invalid contact email dropped" });
      delete row.contact_email;
    }
    if (row.deal_value && !Number.isFinite(Number(row.deal_value.replace(/[,\s]/g, "")))) delete row.deal_value;
    if (row.next_action_due && Number.isNaN(Date.parse(row.next_action_due))) delete row.next_action_due;
    out.push(row);
  });
  return { rows: out, issues };
}

/** Stable identity: Rover id, else website domain, else normalised name+city. */
export function importKey(r: { rover_id?: string | null; website?: string | null; business_name?: string | null; city?: string | null }): string {
  if (r.rover_id) return `id:${r.rover_id.toLowerCase()}`;
  const d = normalizeDomain(r.website);
  if (d) return `d:${d}`;
  return `n:${normalizeName(r.business_name)}|${normalizeName(r.city)}`;
}

/** Collapses duplicate rows within one file; later rows fill blanks only. */
export function dedupeImport(rows: ImportRow[]): { rows: ImportRow[]; duplicates: number } {
  const map = new Map<string, ImportRow>();
  let duplicates = 0;
  for (const r of rows) {
    const k = importKey(r);
    const prev = map.get(k);
    if (prev) {
      duplicates++;
      for (const [f, v] of Object.entries(r)) if (!prev[f as ImportField]) prev[f as ImportField] = v;
    } else map.set(k, { ...r });
  }
  return { rows: [...map.values()], duplicates };
}

/** Stage counts, conversion to next stage, and average days in current stage. */
export function stageStats(prospects: { status: string; stage_changed_at?: string | null; created_at: string }[], now = Date.now()) {
  const idx = (s: string) => (STATUSES as readonly string[]).indexOf(s);
  return STATUSES.filter((s) => s !== "Lost").map((stage, i) => {
    const here = prospects.filter((p) => p.status === stage);
    const reached = prospects.filter((p) => idx(p.status) >= i && p.status !== "Lost").length;
    const next = prospects.filter((p) => idx(p.status) > i && p.status !== "Lost").length;
    const days = here.map((p) => (now - Date.parse(p.stage_changed_at ?? p.created_at)) / 86_400_000);
    return {
      stage,
      count: here.length,
      conversion: reached ? Math.round((next / reached) * 100) : null,
      avgDays: days.length ? Math.round(days.reduce((a, b) => a + b, 0) / days.length) : null,
    };
  });
}

/** Minimal iCalendar file the user opens themselves; Rover never sends invites. */
export function meetingIcs(o: { title: string; start: Date; minutes: number; description?: string; uid: string }): string {
  const f = (d: Date) => d.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
  const esc = (s: string) => s.replace(/\\/g, "\\\\").replace(/[,;]/g, (m) => `\\${m}`).replace(/\r?\n/g, "\\n");
  const end = new Date(o.start.getTime() + o.minutes * 60_000);
  return [
    "BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Rover//Meeting handoff//EN", "BEGIN:VEVENT",
    `UID:${o.uid}@rover`, `DTSTAMP:${f(new Date())}`, `DTSTART:${f(o.start)}`, `DTEND:${f(end)}`,
    `SUMMARY:${esc(o.title)}`, `DESCRIPTION:${esc(o.description ?? "")}`, "END:VEVENT", "END:VCALENDAR",
  ].join("\r\n");
}
