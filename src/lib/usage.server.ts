// Server-owned usage accounting. Quotas come from PLAN_QUOTAS for the effective tier;
// every billable action goes through chargeOnce → usage_ledger (reserve → settle).
import { quotaFor, type UsageKind } from "./plans";

export const currentPeriod = () => new Date().toISOString().slice(0, 7);

async function admin() {
  return (await import("@/integrations/supabase/client.server")).supabaseAdmin;
}

/** Ensures this month's usage row exists and its cached limits match the effective tier. */
export async function ensureUsage(userId: string) {
  const db = await admin();
  const { getEntitlement } = await import("./entitlements.server");
  const ent = await getEntitlement(db, userId);
  const period = currentPeriod();
  const limit = quotaFor(ent.plan, "analysis") ?? 0;
  const leadLimit = quotaFor(ent.plan, "lead_reveal") ?? 0;

  const { data: existing } = await db.from("usage_periods").select("*").eq("user_id", userId).eq("billing_period", period).maybeSingle();
  if (existing) {
    if (existing.analysis_limit !== limit || existing.lead_reveal_limit !== leadLimit) {
      await db.from("usage_periods").update({ analysis_limit: limit, lead_reveal_limit: leadLimit }).eq("id", existing.id);
      return { ...existing, analysis_limit: limit, lead_reveal_limit: leadLimit, tier: ent.plan };
    }
    return { ...existing, tier: ent.plan };
  }
  await db.from("usage_periods").upsert({ user_id: userId, billing_period: period, analysis_limit: limit, lead_reveal_limit: leadLimit }, { onConflict: "user_id,billing_period", ignoreDuplicates: true });
  const { data: created } = await db.from("usage_periods").select("*").eq("user_id", userId).eq("billing_period", period).maybeSingle();
  return {
    ...(created ?? { analyses_used: 0, lead_reveals_used: 0, outreach_used: 0, billing_period: period }),
    analysis_limit: limit,
    lead_reveal_limit: leadLimit,
    tier: ent.plan,
  };
}

export class UsageError extends Error {
  constructor(public code: "over_limit" | "client_over_limit" | "pool_over_limit" | "in_progress" | "already_charged" | "ledger", message?: string) {
    super(message ?? (code === "client_over_limit" ? "This client's monthly allowance is used up. Ask an admin to raise the allowance."
      : code === "pool_over_limit" ? "The agency pool is used up. Ask the agency owner to review the plan quota." : code));
  }
}

/**
 * Charge exactly once for a successful outcome.
 * Reserves 1 unit (atomic, idempotent on `key`), runs `work`, then settles succeeded only when
 * work reports `charge: true`; throws or `charge: false` release the reservation as failed.
 */
export async function chargeOnce<T>(
  userId: string,
  kind: UsageKind,
  key: string,
  ref: string | null,
  work: () => Promise<{ charge: boolean; value: T }>,
): Promise<T> {
  const db = await admin();
  const usage = await ensureUsage(userId);
  const limit = quotaFor(usage.tier, kind);
  // Same key = same operation. A key whose earlier attempt failed moves to key#2, key#3 … so a
  // genuine retry can run, while concurrent duplicates of a live attempt get "in_progress".
  let r: { ok: boolean; id?: string; status: string; replay?: boolean } | null = null;
  for (let attempt = 1; attempt <= 5; attempt++) {
    const { data: res, error } = await db.rpc("reserve_usage", {
      _user_id: userId,
      _kind: kind,
      _key: attempt === 1 ? key : `${key}#${attempt}`,
      _period: usage.billing_period,
      _limit: limit as number,
      _tier: usage.tier,
      ...(ref ? { _ref: ref } : {}),
    });
    if (error || !res) {
      console.error("reserve_usage failed", error);
      throw new UsageError("ledger");
    }
    r = res as { ok: boolean; id?: string; status: string; replay?: boolean };
    if (r.replay && r.status === "failed") continue;
    break;
  }
  if (!r || (r.replay && r.status === "failed")) throw new UsageError("ledger");
  if (!r.ok && r.status === "over_limit") throw new UsageError("over_limit");
  if (r.replay && r.status === "succeeded") throw new UsageError("already_charged");
  if (r.replay) throw new UsageError("in_progress");
  if (!r.id) throw new UsageError("ledger");

  try {
    const out = await work();
    await db.rpc("settle_usage", out.charge ? { _id: r.id, _status: "succeeded" } : { _id: r.id, _status: "failed", _reason: "no billable outcome" });
    return out.value;
  } catch (e) {
    await db.rpc("settle_usage", { _id: r.id, _status: "failed", _reason: e instanceof Error ? e.message.slice(0, 200) : "error" });
    throw e;
  }
}

export type AgencyCharge = { actorId: string; ownerId: string; orgId: string; spaceId: string };

/** Deliver deduped threshold alerts as Rover DMs; the resulting inbox rows contain only the message subject id. */
export async function deliverAgencyUsageAlerts(ledgerId: string) {
  const db = await admin();
  const { data: ledger } = await db.from("usage_ledger").select("org_id").eq("id", ledgerId).maybeSingle();
  if (!ledger?.org_id) return;
  const { data: alerts } = await db.from("agency_usage_alerts").select("*").eq("org_id", ledger.org_id).is("notified_at", null).order("created_at").limit(20);
  if (!alerts?.length) return;
  const [{ ensureRoverDm }, { data: members }, { data: spaces }] = await Promise.all([
    import("./workspace-brief.server"),
    db.from("members").select("user_id").eq("org_id", ledger.org_id).in("role", ["owner", "admin"]),
    db.from("spaces").select("id,name").eq("org_id", ledger.org_id),
  ]);
  for (const alert of alerts) {
    const client = alert.space_id ? (spaces ?? []).find(s => s.id === alert.space_id)?.name ?? "This client" : "Agency pool";
    const label = alert.kind === "analysis" ? "analyses" : alert.kind === "lead_reveal" ? "lead reveals" : "outreach rewrites";
    for (const member of members ?? []) {
      const channelId = await ensureRoverDm(db, alert.org_id, member.user_id);
      const body = `**${client} usage alert**\n${alert.used} of ${alert.quota_limit} monthly ${label} used (${alert.threshold}%).${alert.threshold === 100 ? " New work is blocked until the limit is raised or the next period starts." : " Review the allowance before the limit is reached."}`;
      const { error } = await db.from("messages").insert({ org_id: alert.org_id, channel_id: channelId, author_id: null, author_kind: "agent", agent_id: "rover", body });
      if (error) throw new Error("Usage alert could not be delivered.");
    }
    await db.from("agency_usage_alerts").update({ notified_at: new Date().toISOString() }).eq("id", alert.id);
  }
}

/** Atomic client allowance + org-owner pool reservation, with the same retry/settle/refund lifecycle as Personal. */
export async function chargeAgencyOnce<T>(
  charge: AgencyCharge,
  kind: UsageKind,
  key: string,
  ref: string | null,
  work: () => Promise<{ charge: boolean; value: T }>,
): Promise<T> {
  const db = await admin();
  const usage = await ensureUsage(charge.ownerId);
  const limit = quotaFor(usage.tier, kind);
  let r: { ok: boolean; id?: string; status: string; replay?: boolean } | null = null;
  for (let attempt = 1; attempt <= 5; attempt++) {
    const { data: res, error } = await db.rpc("reserve_agency_usage", {
      _actor_id: charge.actorId, _owner_id: charge.ownerId, _org_id: charge.orgId, _space_id: charge.spaceId,
      _kind: kind, _key: attempt === 1 ? key : `${key}#${attempt}`, _period: usage.billing_period,
      _pool_limit: limit as number, _tier: usage.tier, ...(ref ? { _ref: ref } : {}),
    });
    if (error || !res) { console.error("reserve_agency_usage failed", error); throw new UsageError("ledger"); }
    r = res as { ok: boolean; id?: string; status: string; replay?: boolean };
    if (r.replay && r.status === "failed") continue;
    break;
  }
  if (!r || (r.replay && r.status === "failed")) throw new UsageError("ledger");
  const label = kind === "analysis" ? "analyses" : kind === "lead_reveal" ? "lead reveals" : "outreach rewrites";
  if (!r.ok && r.status === "client_over_limit") throw new UsageError("client_over_limit", `This client's monthly ${label} are used up. Ask an admin to raise the allowance.`);
  if (!r.ok && r.status === "over_limit") throw new UsageError("pool_over_limit", `The agency pool's monthly ${label} are used up. Ask the agency owner to review the plan quota.`);
  if (r.replay && r.status === "succeeded") throw new UsageError("already_charged");
  if (r.replay) throw new UsageError("in_progress");
  if (!r.id) throw new UsageError("ledger");
  const ledgerId = r.id;
  try {
    const out = await work();
    await db.rpc("settle_usage", out.charge ? { _id: ledgerId, _status: "succeeded" } : { _id: ledgerId, _status: "failed", _reason: "no billable outcome" });
    if (out.charge) await deliverAgencyUsageAlerts(ledgerId).catch(() => undefined);
    return out.value;
  } catch (e) {
    await db.rpc("settle_usage", { _id: ledgerId, _status: "failed", _reason: e instanceof Error ? e.message.slice(0, 200) : "error" });
    throw e;
  }
}

/** Refund a succeeded charge (support/correction). Ledger keeps the history. */
export async function refundCharge(ledgerId: string, reason: string) {
  const db = await admin();
  const { data } = await db.rpc("settle_usage", { _id: ledgerId, _status: "refunded", _reason: reason });
  return data;
}
