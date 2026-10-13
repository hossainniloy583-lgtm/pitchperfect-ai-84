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
  constructor(public code: "over_limit" | "in_progress" | "already_charged" | "ledger") {
    super(code);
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

/** Refund a succeeded charge (support/correction). Ledger keeps the history. */
export async function refundCharge(ledgerId: string, reason: string) {
  const db = await admin();
  const { data } = await db.rpc("settle_usage", { _id: ledgerId, _status: "refunded", _reason: reason });
  return data;
}
