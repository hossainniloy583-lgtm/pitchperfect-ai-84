import type { SupabaseClient } from "@supabase/supabase-js";
import { hasFeature, normalizeTier, type Feature, type Tier } from "./plans";

/** Admins get every feature for testing; everyone else gets their subscription tier. */
export async function getEntitlement(supabase: SupabaseClient, userId: string) {
  const [roleRes, subRes] = await Promise.all([
    supabase.from("user_roles").select("role").eq("user_id", userId).eq("role", "admin").maybeSingle(),
    supabase.from("subscriptions").select("plan").eq("user_id", userId).maybeSingle(),
  ]);
  const isAdmin = Boolean(roleRes.data);
  const plan: Tier = isAdmin ? "Agency" : normalizeTier(subRes.data?.plan);
  return { isAdmin, plan, billedPlan: normalizeTier(subRes.data?.plan) };
}

export async function requireFeature(supabase: SupabaseClient, userId: string, feature: Feature) {
  const ent = await getEntitlement(supabase, userId);
  if (!hasFeature(ent.plan, feature)) throw new Error(`UPGRADE_REQUIRED:${feature}`);
  return ent;
}
