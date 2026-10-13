import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

/** Auditable usage view: accepted plan vs effective quota, counters vs ledger, any override disclosed. */
export const getUsageReport = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { supabase, userId } = context;
    const { ensureUsage } = await import("./usage.server");
    const { getEntitlement } = await import("./entitlements.server");
    const { quotaFor } = await import("./plans");
    const [usage, ent] = await Promise.all([ensureUsage(userId), getEntitlement(supabase, userId)]);
    const { data: ledger } = await supabase
      .from("usage_ledger")
      .select("kind, status, quantity, created_at, settled_at, ref_id, reason, effective_tier")
      .eq("billing_period", usage.billing_period)
      .order("created_at", { ascending: false })
      .limit(500);
    const rows = ledger ?? [];
    const kinds = [
      ["analysis", usage.analyses_used ?? 0],
      ["lead_reveal", usage.lead_reveals_used ?? 0],
      ["outreach", usage.outreach_used ?? 0],
    ] as const;
    const quotas = kinds.map(([kind, used]) => {
      const mine = rows.filter((r) => r.kind === kind);
      const sum = (st: string) => mine.filter((r) => r.status === st).reduce((a, r) => a + r.quantity, 0);
      const ledgerNet = sum("succeeded");
      const limit = quotaFor(ent.plan, kind);
      return {
        kind,
        limit,
        used,
        remaining: limit === null ? null : Math.max(limit - used, 0),
        ledgerSucceeded: ledgerNet,
        refunded: sum("refunded"),
        failed: sum("failed"),
        pending: sum("pending"),
        // Usage recorded before the ledger existed (Oct 2026) has no ledger rows.
        preLedger: Math.max(used - ledgerNet, 0),
        consistent: used >= ledgerNet,
      };
    });
    return {
      period: usage.billing_period,
      contractPlan: ent.billedPlan,
      effectivePlan: ent.plan,
      source: ent.source,
      overrideReason: ent.overrideReason,
      overrideExpiresAt: ent.overrideExpiresAt,
      quotas,
      recent: rows.slice(0, 20),
    };
  });
