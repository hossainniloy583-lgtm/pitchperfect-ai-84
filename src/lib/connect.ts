import { z } from "zod";

/** Phase 4b: client-safe rules shared by settings, chat rendering, the brief and the Agency move. */

export const SHARE_EVENTS = ["stage_changed", "deal_won", "deal_lost", "reply_received", "court_verdict"] as const;
export type ShareEvent = (typeof SHARE_EVENTS)[number];
export const SHARE_EVENT_LABELS: Record<ShareEvent, string> = {
  stage_changed: "Stage changed",
  deal_won: "Deal won",
  deal_lost: "Deal lost",
  reply_received: "Reply received",
  court_verdict: "Verifier Court verdict",
};
export const SHARE_DAILY_CAP = 30;

const text = (max: number) => z.string().max(max).nullable().catch(null);

/** The only fields a shared card can carry. Anything else in the row is dropped before rendering. */
export const pipelineCardSchema = z.object({
  type: z.literal("pipeline_update"),
  event: z.enum(SHARE_EVENTS),
  owner_id: z.string().uuid(),
  prospect_id: z.string().uuid().nullable().catch(null),
  company: z.string().max(120).catch("A prospect"),
  stage: text(60).optional(),
  verdict: text(40).optional(),
  draft_kind: text(40).optional(),
  deal_value: z.number().nullable().optional().catch(null),
  currency: text(3).optional(),
});
export type PipelineCard = z.infer<typeof pipelineCardSchema>;
export function readCard(value: unknown): PipelineCard | null {
  const parsed = pipelineCardSchema.safeParse(value);
  return parsed.success ? parsed.data : null;
}

export const VERDICT_LABELS: Record<string, string> = {
  pass: "Passed",
  pass_with_warnings: "Passed with warnings",
  revision_required: "Revision required",
  insufficient_evidence: "Insufficient evidence",
};

export function cardHeadline(card: PipelineCard) {
  switch (card.event) {
    case "stage_changed": return `Moved to ${card.stage ?? "a new stage"}`;
    case "deal_won": return "Deal won";
    case "deal_lost": return "Deal lost";
    case "reply_received": return "Reply received";
    case "court_verdict": return `Verifier Court: ${VERDICT_LABELS[card.verdict ?? ""] ?? "Checked"}`;
  }
}

export function formatDealValue(value: number, currency = "USD") {
  try { return new Intl.NumberFormat(undefined, { style: "currency", currency, maximumFractionDigits: 0 }).format(value); } catch { return `${currency} ${Math.round(value)}`; }
}

export type LinkPreview = { url: string; title: string | null; description: string | null; site_name: string | null; image_url: string | null };
const previewSchema = z.object({
  url: z.string().max(2048).refine(u => /^https?:\/\//i.test(u)),
  title: text(200),
  description: text(300),
  site_name: text(80),
  image_url: z.string().max(2048).nullable().catch(null).transform(u => (u && /^https:\/\//i.test(u) ? u : null)),
});
/** Previews render as plain text; images only when https. */
export function readPreviews(value: unknown): LinkPreview[] {
  if (!Array.isArray(value)) return [];
  return value.slice(0, 2).flatMap(v => { const p = previewSchema.safeParse(v); return p.success ? [p.data] : []; });
}

export const ROVER_DM_PREFIX = "rover:";
export function isRoverDm(channel: { kind: string; dm_key?: string | null | undefined }) {
  return channel.kind === "dm" && Boolean(channel.dm_key?.startsWith(ROVER_DM_PREFIX));
}

// ---------- Daily brief ----------
export const BRIEF_HOUR = 8;

/** Local calendar date and hour for an IANA timezone (falls back to UTC). */
export function localParts(now: Date, timezone: string) {
  let tz = timezone;
  try { new Intl.DateTimeFormat("en-CA", { timeZone: tz }).format(now); } catch { tz = "UTC"; }
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", hourCycle: "h23" }).formatToParts(now);
  const get = (type: string) => parts.find(p => p.type === type)?.value ?? "";
  return { date: `${get("year")}-${get("month")}-${get("day")}`, hour: Number(get("hour")) };
}

/** The scheduled brief is due once the user's local clock reaches the brief hour. */
export function briefDue(now: Date, timezone: string, hour = BRIEF_HOUR) {
  return localParts(now, timezone).hour >= hour;
}

export type BriefData = {
  date: string;
  dueToday: { title: string }[];
  overdue: { title: string; due: string }[];
  unreadMentions: number;
  nextSteps: { name: string; due: string | null }[];
  approvals: number;
  /** Agency A1b: client accounts appear as counts only (name + numbers), never prospect names or details. */
  clients?: ClientNeed[];
};
export type ClientNeed = { name: string; followUps: number; approvals: number };

/** Clients with something waiting, most urgent first; zero-count clients are dropped. */
export function clientsNeedingYou(spaces: { id: string; name: string }[], dueBySpace: Map<string, number>, approvalsBySpace: Map<string, number>): ClientNeed[] {
  return spaces
    .map((s) => ({ name: s.name, followUps: dueBySpace.get(s.id) ?? 0, approvals: approvalsBySpace.get(s.id) ?? 0 }))
    .filter((c) => c.followUps + c.approvals > 0)
    .sort((a, b) => b.followUps + b.approvals - (a.followUps + a.approvals) || a.name.localeCompare(b.name));
}

const esc = (s: string) => s.replace(/[\\`*_[\]#>|~<]/g, m => `\\${m}`).replace(/\s+/g, " ").trim().slice(0, 140);

/** Plain markdown built only from the user's own rows. */
export function formatBrief(b: BriefData) {
  const lines = [`**Your brief for ${b.date}**`, ""];
  const list = (items: string[], empty: string) => (items.length ? items.slice(0, 10).map(i => `- ${i}`).concat(items.length > 10 ? [`- …and ${items.length - 10} more`] : []) : [`- ${empty}`]);
  lines.push("**Tasks due today**", ...list(b.dueToday.map(t => esc(t.title)), "Nothing due today"), "");
  lines.push("**Overdue**", ...list(b.overdue.map(t => `${esc(t.title)} (due ${t.due})`), "Nothing overdue"), "");
  lines.push(`**Unread mentions:** ${b.unreadMentions}`, "");
  lines.push("**Pipeline next steps**", ...list(b.nextSteps.map(s => (s.due ? `${esc(s.name)} (due ${s.due.slice(0, 10)})` : esc(s.name))), "No next steps due"), "");
  lines.push(`**Pending approvals:** ${b.approvals}`);
  if (b.clients?.length) {
    const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? "" : "s"}`;
    lines.push("", "**Clients needing you**", ...list(b.clients.map(c => `${esc(c.name)}: ${[c.followUps ? plural(c.followUps, "follow-up") + " due" : "", c.approvals ? plural(c.approvals, "approval") : ""].filter(Boolean).join(", ")}`), ""));
  }
  return lines.join("\n");
}

// ---------- Agency move ----------
export type StatusCategory = "todo" | "active" | "done";
/** Old Agency statuses map onto the space's status categories. */
export function mapAgencyStatus(status: string): StatusCategory {
  if (status === "done" || status === "completed") return "done";
  if (["in_progress", "follow_up", "doing", "review", "blocked"].includes(status)) return "active";
  return "todo";
}
export const IMPORT_LIST_NAME = "Imported";
