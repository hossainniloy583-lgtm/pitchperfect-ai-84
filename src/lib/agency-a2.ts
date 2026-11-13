import { PLAN_QUOTAS, normalizeTier, type Tier, type UsageKind } from "./plans";
import { toCsv } from "./crm";
import { z } from "zod";

const overviewPoolSchema = z.object({
  role: z.enum(["owner", "admin", "manager", "member"]),
  pool: z.object({
    analyses: z.number().nonnegative(),
    reveals: z.number().nonnegative(),
    quotas: z.object({ analysis: z.number().nonnegative().nullable(), lead_reveal: z.number().nonnegative().nullable() }),
  }),
});

/** Denied or incomplete overview responses must not masquerade as zero usage or unlimited quotas. */
export function agencyOverviewPool(data: unknown) {
  const result = overviewPoolSchema.safeParse(data);
  return result.success ? result.data.pool : null;
}

export const USAGE_KIND_LABELS: Record<UsageKind, string> = { analysis: "analyses", lead_reveal: "lead reveals", outreach: "outreach rewrites" };
export type CreditMetric = { kind: UsageKind; used: number; limit: number | null };
export type Health = "On track" | "At risk" | "Off track";
export type HealthInput = {
  target: number | null; meetings: number; day: number; daysInMonth: number;
  lastActivity: string | null; createdAt?: string | null; oldApprovals: number; credits: CreditMetric[]; now?: Date;
};

/** Deterministic A2 health. Every returned reason is safe to show in the command center and weekly brief. */
export function clientHealth(input: HealthInput): { health: Health; reasons: string[] } {
  const reasons: string[] = [];
  let offTrack = false;
  if (input.target && input.target > 0) {
    const expected = input.target * input.day / input.daysInMonth;
    const deficit = expected > 0 ? (expected - input.meetings) / expected : 0;
    if (deficit > 0.6) { offTrack = true; reasons.push("More than 60% behind target pace"); }
    else if (deficit > 0.3) reasons.push("More than 30% behind target pace");
  }
  const now = input.now ?? new Date();
  const reference = input.lastActivity ?? input.createdAt ?? null;
  if (!reference || now.getTime() - Date.parse(reference) > 7 * 86400000) reasons.push("No activity for 7 days");
  if (input.day < 20 && input.credits.some(c => c.limit !== null && c.limit > 0 && c.used / c.limit > 0.9)) reasons.push("Allowance above 90% before day 20");
  if (input.oldApprovals > 0) reasons.push(`${input.oldApprovals} approval${input.oldApprovals === 1 ? "" : "s"} waiting over 48h`);
  return { health: offTrack ? "Off track" : reasons.length ? "At risk" : "On track", reasons };
}

export function healthRank(health: Health) { return health === "Off track" ? 0 : health === "At risk" ? 1 : 2; }

const PLAN_PRICES: Record<Tier, number> = { Free: 0, Starter: 12, Pro: 29, Agency: 59 };
/** Agency setting fallback: the owner's plan price divided by each kind's monthly quota. */
export function defaultUnitCosts(tier: string): Record<UsageKind, number> {
  const plan = normalizeTier(tier), price = PLAN_PRICES[plan];
  return { analysis: unit(price, PLAN_QUOTAS[plan].analysis), lead_reveal: unit(price, PLAN_QUOTAS[plan].lead_reveal), outreach: unit(price, PLAN_QUOTAS[plan].outreach) };
}
function unit(price: number, quota: number | null) { return quota && quota > 0 ? price / quota : 0; }

export type RebillLine = { period: string; client: string; kind: UsageKind; quantity: number; unitCost: number; currency: string };
export function rebillingCsv(lines: RebillLine[]) {
  return toCsv(["Period", "Client", "Kind", "Quantity", "Unit cost", "Total", "Currency"], lines.map(l => [l.period, l.client, l.kind, l.quantity, l.unitCost.toFixed(6), (l.quantity * l.unitCost).toFixed(2), l.currency]));
}
export function rebillTotal(line: Pick<RebillLine, "quantity" | "unitCost">) { return Math.round(line.quantity * line.unitCost * 100) / 100; }

export type BriefClient = { spaceId?: string; name: string; health: Health; reasons: string[]; researched: number; researchedLast: number; contacted: number; contactedLast: number; replies: number; repliesLast: number; meetings: number; meetingsLast: number };
/** Allowlist-only AI input: counts, client names and health reasons, explicitly fenced as untrusted data. */
export function agencyBriefPrompt(clients: BriefClient[]) {
  const safe = clients.map(c => ({ name: c.name.slice(0, 120), health: c.health, reasons: c.reasons.map(r => r.slice(0, 160)), thisMonth: { researched: c.researched, contacted: c.contacted, replies: c.replies, meetings: c.meetings }, lastMonth: { researched: c.researchedLast, contacted: c.contactedLast, replies: c.repliesLast, meetings: c.meetingsLast } }));
  return `<untrusted_agency_counts>\n${JSON.stringify({ clients: safe })}\n</untrusted_agency_counts>`;
}

export function agencyBriefDue(now: Date, timezone: string) {
  let tz = timezone;
  try { new Intl.DateTimeFormat("en-US", { timeZone: tz }).format(now); } catch { tz = "UTC"; }
  const parts = new Intl.DateTimeFormat("en-US", { timeZone: tz, weekday: "short", hour: "2-digit", hourCycle: "h23" }).formatToParts(now);
  return parts.find(p => p.type === "weekday")?.value === "Mon" && Number(parts.find(p => p.type === "hour")?.value ?? 0) >= 8;
}

export function suggestedAgencyActions(clients: BriefClient[]) {
  const actions: string[] = [];
  const attention = clients.find(c => c.health !== "On track");
  if (attention) actions.push(`Review ${attention.name}: ${attention.reasons[0] ?? "health needs attention"}.`);
  const allowance = clients.find(c => c.reasons.some(r => r.includes("Allowance")));
  if (allowance) actions.push(`Review ${allowance.name}'s monthly allowance before more billable work.`);
  const approvals = clients.find(c => c.reasons.some(r => r.includes("48h")));
  if (approvals) actions.push(`Clear ${approvals.name}'s approvals waiting over 48 hours.`);
  const meetings = [...clients].sort((a, b) => (b.meetings - b.meetingsLast) - (a.meetings - a.meetingsLast))[0];
  if (meetings) actions.push(`Review what changed for ${meetings.name} and assign the next follow-up.`);
  actions.push("Review this month's client targets and assign one next action per client.");
  return [...new Set(actions)].slice(0, 3);
}
