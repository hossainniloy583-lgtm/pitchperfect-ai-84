import type { SupabaseClient } from "@supabase/supabase-js";
import { hasFeature, resolveTier, type Feature } from "./plans";

/** One server-owned answer for "what can this user do": subscription, explicit override or admin test access. */
export async function getEntitlement(supabase: SupabaseClient, userId: string) {
  const nowIso = new Date().toISOString();
  const [roleRes, subRes, ovRes] = await Promise.all([
    supabase.from("user_roles").select("role").eq("user_id", userId).eq("role", "admin").maybeSingle(),
    supabase.from("subscriptions").select("plan").eq("user_id", userId).maybeSingle(),
    supabase
      .from("entitlement_overrides")
      .select("tier, reason, expires_at")
      .eq("user_id", userId)
      .gt("expires_at", nowIso)
      .order("expires_at", { ascending: false })
      .limit(1)
      .maybeSingle(),
  ]);
  const isAdmin = Boolean(roleRes.data);
  const r = resolveTier({ billed: subRes.data?.plan, isAdmin, override: ovRes.data ?? null, nowIso });
  return { isAdmin, plan: r.tier, billedPlan: r.billed, source: r.source, overrideReason: r.reason, overrideExpiresAt: r.expiresAt };
}

export async function requireFeature(supabase: SupabaseClient, userId: string, feature: Feature) {
  const ent = await getEntitlement(supabase, userId);
  if (!hasFeature(ent.plan, feature)) throw new Error(`UPGRADE_REQUIRED:${feature}`);
  return ent;
}
