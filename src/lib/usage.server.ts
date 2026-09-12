const PLAN_LIMITS: Record<string, number> = { Free: 3, Starter: 30, Pro: 150, Agency: 500 };

export async function ensureUsage(userId: string) {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const period = new Date().toISOString().slice(0, 7);

  const { data: sub } = await supabaseAdmin
    .from("subscriptions")
    .select("plan")
    .eq("user_id", userId)
    .maybeSingle();
  const limit = PLAN_LIMITS[sub?.plan ?? "Free"] ?? 3;

  const { data: existing } = await supabaseAdmin
    .from("usage_periods")
    .select("*")
    .eq("user_id", userId)
    .eq("billing_period", period)
    .maybeSingle();

  if (existing) {
    if (existing.analysis_limit !== limit) {
      await supabaseAdmin
        .from("usage_periods")
        .update({ analysis_limit: limit })
        .eq("id", existing.id);
      return { ...existing, analysis_limit: limit };
    }
    return existing;
  }

  const { data: created } = await supabaseAdmin
    .from("usage_periods")
    .insert({ user_id: userId, billing_period: period, analysis_limit: limit })
    .select()
    .single();

  return created ?? { analyses_used: 0, analysis_limit: limit, billing_period: period };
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
