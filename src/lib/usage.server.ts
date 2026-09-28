const PLAN_LIMITS: Record<string, number> = { Free: 10, Starter: 100, Pro: 250, Agency: 2000 };
const LEAD_LIMITS: Record<string, number> = { Free: 50, Starter: 200, Pro: 400, Agency: 5000 };

export async function ensureUsage(userId: string) {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const period = new Date().toISOString().slice(0, 7);

  const { data: sub } = await supabaseAdmin
    .from("subscriptions")
    .select("plan")
    .eq("user_id", userId)
    .maybeSingle();
  const limit = PLAN_LIMITS[sub?.plan ?? "Free"] ?? 10;
  const leadLimit = LEAD_LIMITS[sub?.plan ?? "Free"] ?? 50;

  const { data: existing } = await supabaseAdmin
    .from("usage_periods")
    .select("*")
    .eq("user_id", userId)
    .eq("billing_period", period)
    .maybeSingle();

  if (existing) {
    if (existing.analysis_limit !== limit || existing.lead_reveal_limit !== leadLimit) {
      await supabaseAdmin
        .from("usage_periods")
        .update({ analysis_limit: limit, lead_reveal_limit: leadLimit })
        .eq("id", existing.id);
      return { ...existing, analysis_limit: limit, lead_reveal_limit: leadLimit };
    }
    return existing;
  }

  const { data: created } = await supabaseAdmin
    .from("usage_periods")
    .insert({ user_id: userId, billing_period: period, analysis_limit: limit, lead_reveal_limit: leadLimit })
    .select()
    .single();

  return (
    created ?? {
      analyses_used: 0,
      analysis_limit: limit,
      lead_reveals_used: 0,
      lead_reveal_limit: leadLimit,
      outreach_used: 0,
      billing_period: period,
    }
  );
}

export async function consumeCredit(userId: string, period: string) {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { data: row } = await supabaseAdmin
    .from("usage_periods")
    .select("id, analyses_used")
    .eq("user_id", userId)
    .eq("billing_period", period)
    .maybeSingle();
  if (!row) return;
  await supabaseAdmin
    .from("usage_periods")
    .update({ analyses_used: row.analyses_used + 1 })
    .eq("id", row.id);
}

export async function consumeOutreach(userId: string, period: string) {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { data: row } = await supabaseAdmin
    .from("usage_periods")
    .select("id, outreach_used")
    .eq("user_id", userId)
    .eq("billing_period", period)
    .maybeSingle();
  if (!row) return;
  await supabaseAdmin.from("usage_periods").update({ outreach_used: row.outreach_used + 1 }).eq("id", row.id);
}
