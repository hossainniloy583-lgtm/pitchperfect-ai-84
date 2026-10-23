/**
 * Pure Work Desk rules: next-best-action queue, alert suppression, budgets and signal detection.
 * Shared by server code, the Work Desk page and tests. No I/O here.
 */

export type QueueKind = "warm_reply" | "due_follow_up" | "blocked_mission" | "new_signal" | "top_opportunity" | "aging_deal" | "stale_record";
export type Effort = "5 min" | "15 min" | "30 min";

export type QueueItem = {
  key: string;
  kind: QueueKind;
  prospect_id: string;
  prospect: string;
  title: string;
  why_now: string;
  source: { label: string; url?: string | null };
  observed_at: string;
  value: string;
  confidence: "low" | "medium" | "high";
  effort: Effort;
  review: string;
  action: "open_prospect" | "open_mission";
  mission_id?: string;
  is_new?: boolean;
};

const PRIORITY: Record<QueueKind, number> = {
  warm_reply: 100, due_follow_up: 90, blocked_mission: 80, new_signal: 70, top_opportunity: 60, aging_deal: 50, stale_record: 30,
};
export const STALE_DAYS = 30;
export const AGING_DEAL_DAYS = 14;
export const WARM_REPLY_HOURS = 24;
const DAY = 86_400_000;

/** A valid IANA time zone, or UTC when unknown/blank. */
export function safeTimeZone(tz: string | null | undefined): string {
  if (!tz) return "UTC";
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz });
    return tz;
  } catch {
    return "UTC";
  }
}

/** Calendar date (YYYY-MM-DD) for `now` in the given time zone. */
export function localDate(nowIso: string, tz: string | null | undefined): string {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: safeTimeZone(tz), year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(new Date(nowIso));
  const g = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
  return `${g("year")}-${g("month")}-${g("day")}`;
}

export type DeskInput = {
  prospects: { id: string; business_name: string; status: string; opportunity_score: number | null; updated_at: string; outcome?: string | null; website?: string | null }[];
  activities: { prospect_id: string; kind: string; due_at: string | null; created_at: string }[];
  missions: { id: string; prospect_id: string | null; title: string; status: string; updated_at: string }[];
  deals: { prospect_id: string; title: string; value: number | null; currency: string | null; outcome: string | null; updated_at: string }[];
  analyses: { prospect_id: string; created_at: string }[];
  signals: { id: string; prospect_id: string; kind: string; summary: string; source_url: string; checked_at: string; confidence: "low" | "medium" | "high"; status: string }[];
  /** Prospects that must not receive outreach suggestions (opt-out / do-not-contact). */
  optedOut: Set<string>;
};

const OUTREACH_KINDS = new Set<QueueKind>(["warm_reply", "due_follow_up", "top_opportunity", "new_signal", "aging_deal"]);
const CLOSED = new Set(["Won", "Lost"]);

/** Shared do-not-contact matching used by Work Desk and the agent guard. */
export function optedOut(p: { business_name: string; website?: string | null; outcome?: string | null }, facts: { label: string; value: string }[]) {
  const domain=(p.website??"").toLowerCase().replace(/^https?:\/\//,"").replace(/^www\./,"").split("/")[0]??"";
  return p.outcome === "opted_out" || facts.some(f=>{
    const text=`${f.label} ${f.value}`.toLowerCase();
    return (!!p.business_name && text.includes(p.business_name.toLowerCase())) || (!!domain && text.includes(domain));
  });
}

export function hasProvenance(i: QueueItem) {
  return !!i.source?.label && !!i.observed_at && !Number.isNaN(Date.parse(i.observed_at)) && !!i.value;
}

/** Build the prioritized queue. Every item carries source, observed time and value; items without them are dropped. */
export function buildQueue(input: DeskInput, nowIso: string): QueueItem[] {
  const now = Date.parse(nowIso);
  const byId = new Map(input.prospects.map((p) => [p.id, p]));
  const items: QueueItem[] = [];
  const latestAct = new Map<string, string>();
  for (const a of input.activities) if ((latestAct.get(a.prospect_id) ?? "") < a.created_at) latestAct.set(a.prospect_id, a.created_at);
  const lastAnalysis = new Map<string, string>();
  for (const a of input.analyses) if ((lastAnalysis.get(a.prospect_id) ?? "") < a.created_at) lastAnalysis.set(a.prospect_id, a.created_at);
  const score = (p: { opportunity_score: number | null }) => (p.opportunity_score != null ? `Score ${p.opportunity_score}/100` : "Unscored");

  for (const p of input.prospects) {
    if (CLOSED.has(p.status)) continue;
    const touched = latestAct.get(p.id) ?? p.updated_at;
    if (p.status === "Replied" && now - Date.parse(touched) >= WARM_REPLY_HOURS * 3600_000) {
      items.push({ key: `warm_reply:${p.id}:${touched}`, kind: "warm_reply", prospect_id: p.id, prospect: p.business_name, title: "Answer a warm reply", why_now: `They replied and nothing has been logged for ${Math.floor((now - Date.parse(touched)) / 3600_000)} hours.`, source: { label: "Pipeline status: Replied" }, observed_at: touched, value: score(p), confidence: "high", effort: "15 min", review: "You write and send the reply yourself.", action: "open_prospect" });
    }
    const analyzedAt = lastAnalysis.get(p.id);
    if ((p.opportunity_score ?? 0) >= 80 && ["New", "Reviewed", "Ready to Contact"].includes(p.status) && analyzedAt) {
      items.push({ key: `top_opportunity:${p.id}:${analyzedAt}`, kind: "top_opportunity", prospect_id: p.id, prospect: p.business_name, title: "Reach out to a high-fit prospect", why_now: "Scored High in its latest analysis and has not been contacted yet.", source: { label: "Rover analysis" }, observed_at: analyzedAt, value: score(p), confidence: "medium", effort: "15 min", review: "Review the draft and its claim check before sending.", action: "open_prospect" });
    }
    const checkedAt = analyzedAt ?? p.updated_at;
    if (now - Date.parse(checkedAt) >= STALE_DAYS * DAY && !["Replied", "Meeting Booked"].includes(p.status)) {
      const days = Math.floor((now - Date.parse(checkedAt)) / DAY);
      items.push({ key: `stale_record:${p.id}:${checkedAt}`, kind: "stale_record", prospect_id: p.id, prospect: p.business_name, title: "Re-check an out-of-date record", why_now: `Research is ${days} days old; details may have changed.`, source: { label: analyzedAt ? "Last analysis" : "Last record update" }, observed_at: checkedAt, value: score(p), confidence: "high", effort: "5 min", review: "Re-analysis uses one analysis credit only if you start it.", action: "open_prospect" });
    }
  }

  // Due follow-ups: latest follow_up per prospect whose due time has passed and no later "sent".
  const perProspect = new Map<string, DeskInput["activities"]>();
  for (const a of input.activities) perProspect.set(a.prospect_id, [...(perProspect.get(a.prospect_id) ?? []), a]);
  for (const [pid, acts] of perProspect) {
    const p = byId.get(pid);
    if (!p || CLOSED.has(p.status)) continue;
    const sorted = [...acts].sort((a, b) => b.created_at.localeCompare(a.created_at));
    const fu = sorted.find((a) => a.kind === "follow_up" && a.due_at);
    const sent = sorted.find((a) => a.kind === "sent");
    if (fu?.due_at && Date.parse(fu.due_at) <= now && (!sent || fu.created_at >= sent.created_at)) {
      items.push({ key: `due_follow_up:${pid}:${fu.due_at}`, kind: "due_follow_up", prospect_id: pid, prospect: p.business_name, title: "Send a due follow-up", why_now: `Follow-up was due ${new Date(fu.due_at).toISOString().slice(0, 10)}.`, source: { label: "Your scheduled follow-up" }, observed_at: fu.due_at, value: score(p), confidence: "high", effort: "5 min", review: "Rover can draft it; you send it.", action: "open_prospect" });
    }
  }

  for (const m of input.missions) {
    const p = m.prospect_id ? byId.get(m.prospect_id) : undefined;
    if (!p || !["needs_input", "paused", "failed"].includes(m.status)) continue;
    items.push({ key: `blocked_mission:${m.id}:${m.updated_at}`, kind: "blocked_mission", prospect_id: p.id, prospect: p.business_name, mission_id: m.id, title: `Unblock "${m.title}"`, why_now: m.status === "paused" ? "This mission is paused waiting for you." : "This mission stopped and needs your input.", source: { label: "Rover Team mission" }, observed_at: m.updated_at, value: score(p), confidence: "high", effort: "5 min", review: "Nothing continues until you choose.", action: "open_mission" });
  }

  for (const d of input.deals) {
    const p = byId.get(d.prospect_id);
    if (!p || d.outcome || CLOSED.has(p.status) || now - Date.parse(d.updated_at) < AGING_DEAL_DAYS * DAY) continue;
    const v = d.value != null ? `${d.currency ?? ""} ${d.value}`.trim() : score(p);
    items.push({ key: `aging_deal:${d.prospect_id}:${d.updated_at}`, kind: "aging_deal", prospect_id: p.id, prospect: p.business_name, title: `Check on "${d.title}"`, why_now: `No update for ${Math.floor((now - Date.parse(d.updated_at)) / DAY)} days.`, source: { label: "Deal record" }, observed_at: d.updated_at, value: v, confidence: "high", effort: "15 min", review: "Rover can prepare a call brief from verified evidence.", action: "open_prospect" });
  }

  for (const s of input.signals) {
    const p = byId.get(s.prospect_id);
    if (!p || CLOSED.has(p.status) || (s.status !== "new" && s.status !== "seen")) continue;
    items.push({ key: `new_signal:${s.id}`, kind: "new_signal", prospect_id: p.id, prospect: p.business_name, title: s.summary, why_now: `Detected on their website on ${s.checked_at.slice(0, 10)}.`, source: { label: "Their website", url: s.source_url }, observed_at: s.checked_at, value: score(p), confidence: s.confidence, effort: "15 min", review: "Check the page yourself before mentioning it.", action: "open_prospect" });
  }

  return items
    .filter((i) => byId.has(i.prospect_id))
    .filter((i) => !(OUTREACH_KINDS.has(i.kind) && input.optedOut.has(i.prospect_id)))
    .filter(hasProvenance)
    .sort((a, b) => PRIORITY[b.kind] - PRIORITY[a.kind] || b.observed_at.localeCompare(a.observed_at));
}

export type AlertRow = { alert_key: string; last_shown_at: string; snoozed_until: string | null; dismissed: boolean };

/** "hide" = dismissed/snoozed; "new" = alert now; "quiet" = show in queue but don't re-alert within the quiet period. */
export function alertState(row: AlertRow | undefined, nowIso: string, quietDays: number): "new" | "quiet" | "hide" {
  if (!row) return "new";
  if (row.dismissed) return "hide";
  if (row.snoozed_until && row.snoozed_until > nowIso) return "hide";
  if (Date.parse(nowIso) - Date.parse(row.last_shown_at) >= quietDays * DAY) return "new";
  return "quiet";
}

export type BudgetState = { paused: boolean; usedToday: number; usedMonth: number; daily: number; monthly: number };
export function budgetDecision(b: BudgetState): "ok" | "paused" | "daily_cap" | "monthly_cap" {
  if (b.paused) return "paused";
  if (b.usedMonth >= b.monthly) return "monthly_cap";
  if (b.usedToday >= b.daily) return "daily_cap";
  return "ok";
}

// ---- Signal detection (deterministic, no AI cost) ----
const HIRING = /\b(we(?:'|’)re hiring|we are hiring|join our team|open positions|current vacancies|now hiring|careers at)\b/i;
const ANNOUNCE = /\b(now open|grand opening|new location|we(?:'|’)re excited to announce|announcing|just launched|newly launched)\b/i;

/** Normalize page text so dates, times, counters and whitespace don't cause false "site changed" signals. */
export function normalizeForHash(text: string) {
  return text
    .toLowerCase()
    .replace(/\d+/g, "#")
    .replace(/\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\b/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

export function simpleHash(s: string) {
  let h1 = 0x811c9dc5, h2 = 0x01000193;
  for (let i = 0; i < s.length; i++) {
    h1 = Math.imul(h1 ^ s.charCodeAt(i), 16777619);
    h2 = Math.imul(h2 ^ s.charCodeAt(i), 2246822519);
  }
  return ((h1 >>> 0).toString(16).padStart(8, "0") + (h2 >>> 0).toString(16).padStart(8, "0"));
}

function sentenceAround(text: string, re: RegExp) {
  const m = re.exec(text);
  if (!m) return null;
  const start = Math.max(0, text.lastIndexOf(".", m.index) + 1);
  const end = text.indexOf(".", m.index + m[0].length);
  return text.slice(start, end < 0 ? Math.min(text.length, m.index + 160) : end + 1).replace(/\s+/g, " ").trim().slice(0, 240);
}

export type DetectedSignal = { kind: "site_change" | "hiring" | "announcement"; summary: string; excerpt: string | null; confidence: "low" | "medium" | "high"; dedupe_key: string };

/**
 * Compare a fresh page check with the last one. The first check is a baseline only (no signal).
 * A text change alone is low confidence; hiring/announcement phrases only fire when newly present.
 */
export function detectSignals(prospectId: string, prev: { hash: string | null; flags: Record<string, string | null> }, text: string, kinds: string[]) {
  const norm = normalizeForHash(text);
  const hash = simpleHash(norm);
  const hiring = sentenceAround(text, HIRING);
  const announce = sentenceAround(text, ANNOUNCE);
  const flags = { hiring: hiring ? simpleHash(normalizeForHash(hiring)) : null, announcement: announce ? simpleHash(normalizeForHash(announce)) : null };
  const out: DetectedSignal[] = [];
  if (prev.hash) {
    if (kinds.includes("hiring") && hiring && flags.hiring !== prev.flags["hiring"]) out.push({ kind: "hiring", summary: "Hiring language appeared on their website", excerpt: hiring, confidence: "medium", dedupe_key: `hiring:${prospectId}:${flags.hiring}` });
    if (kinds.includes("announcement") && announce && flags.announcement !== prev.flags["announcement"]) out.push({ kind: "announcement", summary: "A new announcement appeared on their website", excerpt: announce, confidence: "medium", dedupe_key: `announcement:${prospectId}:${flags.announcement}` });
    if (kinds.includes("site_change") && hash !== prev.hash && !out.length) out.push({ kind: "site_change", summary: "Their website content changed", excerpt: null, confidence: "low", dedupe_key: `site_change:${prospectId}:${hash}` });
  }
  return { hash, flags, signals: out };
}
