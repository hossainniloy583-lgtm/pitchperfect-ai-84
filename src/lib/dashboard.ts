import inflect from "pluralize";

// Pure, client-safe aggregation helpers for the analytics dashboard.
// Every number is derived from real rows passed in; nothing is estimated.

export const RANGES = [7, 30, 90, 0] as const;
export type RangeDays = (typeof RANGES)[number];

export const CONTACTED_STATUSES = ["Contacted", "Replied", "Meeting Booked", "Qualified", "Won"];
export const REPLIED_STATUSES = ["Replied", "Meeting Booked", "Qualified", "Won"];
export const CHANNELS = ["Email", "WhatsApp", "Instagram", "LinkedIn"] as const;

const DAY = 86_400_000;

export type DashProspect = {
  id: string;
  created_at: string;
  status: string;
  opportunity_score: number | null;
  stage_changed_at?: string | null;
  updated_at?: string | null;
  industry?: string | null;
  country?: string | null;
  recommended_service?: string | null;
};
export type DashActivity = { prospect_id: string; kind: string; channel: string | null; detail: string | null; created_at: string };

export function isContacted(status: string) {
  return CONTACTED_STATUSES.includes(status) || status === "Lost";
}
export function isReplied(status: string) {
  return REPLIED_STATUSES.includes(status);
}

export function normalizeChannel(raw: string | null | undefined): (typeof CHANNELS)[number] | null {
  const c = (raw ?? "").toLowerCase().replace(/[^a-z]/g, "");
  if (c === "email" || c === "gmail") return "Email";
  if (c === "whatsapp") return "WhatsApp";
  if (c === "instagram" || c === "instagramdm") return "Instagram";
  if (c === "linkedin" || c === "linkedindm") return "LinkedIn";
  return null;
}

/** When a prospect was contacted: first send activity, else a stage move to Contacted, else stage_changed_at. */
export function contactInfo(p: DashProspect, acts: DashActivity[]): { at: string | null; channel: (typeof CHANNELS)[number] | null } {
  if (!isContacted(p.status)) return { at: null, channel: null };
  const mine = acts.filter((a) => a.prospect_id === p.id).sort((a, b) => a.created_at.localeCompare(b.created_at));
  const sent = mine.find((a) => ["sent", "contact", "outreach"].includes(a.kind));
  if (sent) return { at: sent.created_at, channel: normalizeChannel(sent.channel) };
  return { at: p.stage_changed_at ?? p.updated_at ?? null, channel: null };
}

export function replyAt(p: DashProspect, acts: DashActivity[]): string | null {
  if (!isReplied(p.status)) return null;
  const stage = acts
    .filter((a) => a.prospect_id === p.id && (a.kind === "reply" || (a.kind === "stage" && /replied/i.test(a.detail ?? ""))))
    .sort((a, b) => a.created_at.localeCompare(b.created_at))[0];
  return stage?.created_at ?? p.stage_changed_at ?? p.updated_at ?? null;
}

export function rangeWindow(rangeDays: RangeDays, now: number, earliest?: number) {
  if (rangeDays === 0) return { start: earliest ?? now, end: now, prevStart: null as number | null };
  const start = now - rangeDays * DAY;
  return { start, end: now, prevStart: start - rangeDays * DAY };
}

export const inWindow = (iso: string | null | undefined, start: number, end: number) => {
  if (!iso) return false;
  const t = Date.parse(iso);
  return t >= start && t <= end;
};

/** Monday 00:00 UTC of the week containing t. */
export function weekStart(t: number) {
  const d = new Date(t);
  d.setUTCHours(0, 0, 0, 0);
  const dow = (d.getUTCDay() + 6) % 7;
  return d.getTime() - dow * DAY;
}

export function weekBuckets(start: number, end: number, maxWeeks = 52) {
  const out: number[] = [];
  for (let w = weekStart(start); w <= end; w += 7 * DAY) out.push(w);
  return out.slice(-maxWeeks);
}

export function bucketWeekly(times: (string | null)[], buckets: number[]) {
  const counts = buckets.map(() => 0);
  for (const iso of times) {
    if (!iso) continue;
    const w = weekStart(Date.parse(iso));
    const i = buckets.indexOf(w);
    if (i >= 0) counts[i] = (counts[i] ?? 0) + 1;
  }
  return counts;
}

export const FUNNEL_STAGES = ["Found", "Analyzed", "Reviewed", "Contacted", "Replied", "Meeting booked", "Won"] as const;
const STATUS_RANK: Record<string, number> = {
  New: 0, Reviewed: 2, "Ready to Contact": 2, Contacted: 3, Lost: 3, Replied: 4, "Meeting Booked": 5, Qualified: 5, Won: 6,
};

export function funnel(prospects: DashProspect[]) {
  const counts = FUNNEL_STAGES.map(() => 0);
  for (const p of prospects) {
    let rank = STATUS_RANK[p.status] ?? 0;
  if (rank < 1 && p.opportunity_score != null) rank = 1;
    for (let i = 0; i <= rank; i++) {
      // Analyzed requires a score unless the prospect has clearly moved past it.
      counts[i] = (counts[i] ?? 0) + 1;
    }
  }
  return FUNNEL_STAGES.map((stage, i) => ({ stage, count: counts[i] ?? 0 }));
}

export function opportunityMix(prospects: DashProspect[]) {
  const scored = prospects.flatMap((p) => p.opportunity_score == null ? [] : [p.opportunity_score]);
  return {
    high: scored.filter((s) => s >= 80).length,
    medium: scored.filter((s) => s >= 60 && s < 80).length,
    low: scored.filter((s) => s < 60).length,
    avg: scored.length ? Math.round(scored.reduce((a, b) => a + b, 0) / scored.length) : null,
  };
}

export type Kpis = {
  added: number; analyzed: number; avgScore: number | null; high: number; contacted: number; replied: number; replyRate: number | null;
};

export function kpis(cohort: DashProspect[], contacted: number, replied: number): Kpis {
  const mix = opportunityMix(cohort);
  return {
    added: cohort.length,
    analyzed: mix.high + mix.medium + mix.low,
    avgScore: mix.avg,
    high: mix.high,
    contacted,
    replied,
    replyRate: contacted ? Math.round((replied / contacted) * 100) : null,
  };
}

/** Delta vs prior period; null when there is no earlier data to compare. */
export function delta(current: number | null, previous: number | null | undefined) {
  if (current == null || previous == null) return null;
  return current - previous;
}

export function topCounts(values: (string | null | undefined)[], n: number, withOther: boolean, category = true) {
  const map = new Map<string, number>();
  for (const v of values) {
    const k = category ? normalizeCategory(v) : (v?.trim().toLowerCase().replace(/\s+/g, " ").replace(/\b[a-z]/g, (c) => c.toUpperCase()) ?? "");
    if (!k) continue;
    map.set(k, (map.get(k) ?? 0) + 1);
  }
  const sorted = [...map.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  const top = sorted.slice(0, n).map(([label, count]) => ({ label, count }));
  const rest = sorted.slice(n).reduce((a, [, c]) => a + c, 0);
  if (withOther && rest > 0) top.push({ label: "Other", count: rest });
  return top;
}

export function pluralize(count: number, word: string) {
  return `${count} ${inflect(word, count)}`;
}

export function normalizeCategory(raw: string | null | undefined) {
  const value = raw?.trim().toLowerCase().replace(/\s+/g, " ");
  if (!value) return "";
  const singular = inflect.singular(value);
  // Countable industries use a plural label; mass-noun service names stay natural.
  const label = /\b(restaurant|cafe|practice|agency|gym|hotel|clinic|salon|store|company)$/.test(singular) ? inflect.plural(singular) : singular;
  return label.replace(/\b[a-z]/g, (c) => c.toUpperCase());
}

export function distributionInsight(items: { label: string; count: number }[], category: string) {
  const total = items.reduce((n, i) => n + i.count, 0);
  const first = items[0];
  if (!first || !total) return undefined;
  if (items.filter((i) => i.count === first.count).length > 1) {
    return `Your ${pluralize(total, "prospect")} are spread across ${pluralize(items.length, category)}.`;
  }
  return `${first.label} · ${pluralize(first.count, "prospect")} · ${Math.round(first.count / total * 100)}%.`;
}

export function periodContacts(prospects: DashProspect[], acts: DashActivity[], start: number, end: number) {
  return prospects.map((p) => ({ p, contact: contactInfo(p, acts), reply: replyAt(p, acts) }))
    .filter((i) => inWindow(i.contact.at, start, end));
}

export function periodFunnel(prospects: DashProspect[], acts: DashActivity[], start: number, end: number) {
  const contacts = periodContacts(prospects, acts, start, end);
  const cohort = prospects.filter((p) => inWindow(p.created_at, start, end));
  const result = funnel(cohort);
  for (let i = 3; i < result.length; i++) {
    const row = result[i];
    if (row) row.count = funnel(contacts.map((c) => c.p))[i]?.count ?? 0;
  }
  // Include older prospects that progressed in this period in the reached stages.
  const reached = new Map([...cohort, ...contacts.map((c) => c.p)].map((p) => [p.id, p]));
  const earlier = funnel([...reached.values()]);
  for (let i = 0; i < 3; i++) { const row = result[i]; if (row) row.count = earlier[i]?.count ?? 0; }
  return result;
}

export function trimTrend<T extends { added: number; contacted: number }>(rows: T[]) {
  const first = rows.findIndex((r) => r.added || r.contacted);
  return rows.slice(first < 0 ? Math.max(0, rows.length - 6) : Math.min(first, Math.max(0, rows.length - 6)));
}
