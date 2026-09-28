import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

export const getMyContext = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { supabase, userId } = context;
    const period = new Date().toISOString().slice(0, 7);

    const [profileRes, servicesRes, usageRes, subRes] = await Promise.all([
      supabase.from("profiles").select("*").eq("id", userId).maybeSingle(),
      supabase.from("user_services").select("service_name").eq("user_id", userId),
      supabase
        .from("usage_periods")
        .select("*")
        .eq("user_id", userId)
        .eq("billing_period", period)
        .maybeSingle(),
      supabase.from("subscriptions").select("*").eq("user_id", userId).maybeSingle(),
    ]);

    const { getEntitlement } = await import("./entitlements.server");
    const ent = await getEntitlement(supabase, userId);
    const limits: Record<string, number> = { Free: 10, Starter: 100, Pro: 250, Agency: 2000 };

    return {
      profile: profileRes.data,
      services: (servicesRes.data ?? []).map((s) => s.service_name),
      usage: usageRes.data ?? { analyses_used: 0, analysis_limit: limits[ent.billedPlan] ?? 10, outreach_used: 0, billing_period: period },
      subscription: subRes.data ?? { plan: "Free", status: "active" },
      plan: ent.plan,
      isAdmin: ent.isAdmin,
    };
  });

export const saveOnboarding = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(
    (input: {
      account_type?: string;
      services?: string[];
      target_industries?: string;
      target_markets?: string;
      client_size?: string;
      skipped?: boolean;
    }) => input,
  )
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;

    if (data.skipped) {
      const { error } = await supabase
        .from("profiles")
        .update({ onboarded: true })
        .eq("id", userId);
      if (error) throw new Error("Could not save your details.");
      return { ok: true };
    }

    const { error: pErr } = await supabase
      .from("profiles")
      .update({
        account_type: data.account_type ?? null,
        target_industries: data.target_industries ?? null,
        target_markets: data.target_markets ?? null,
        client_size: data.client_size ?? null,
        onboarded: true,
      })
      .eq("id", userId);
    if (pErr) throw new Error("Could not save your details.");

    const services = data.services ?? [];
    await supabase.from("user_services").delete().eq("user_id", userId);
    if (services.length) {
      const rows = services.slice(0, 20).map((s) => ({ user_id: userId, service_name: s }));
      const { error } = await supabase.from("user_services").insert(rows);
      if (error) throw new Error("Could not save your services.");
    }
    return { ok: true };
  });

export const updateProfile = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(
    (input: {
      full_name?: string;
      agency_name?: string;
      website?: string;
      country?: string;
      outreach_tone?: string;
      outreach_length?: string;
      target_markets?: string;
      agency_description?: string;
    }) => input,
  )
  .handler(async ({ data, context }) => {
    const { error } = await context.supabase
      .from("profiles")
      .update(data)
      .eq("id", context.userId);
    if (error) throw new Error("Could not save your profile.");
    return { ok: true };
  });

export const updateServices = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: { services: string[] }) => input)
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;
    await supabase.from("user_services").delete().eq("user_id", userId);
    if (data.services.length) {
      const { error } = await supabase
        .from("user_services")
        .insert(data.services.slice(0, 20).map((s) => ({ user_id: userId, service_name: s })));
      if (error) throw new Error("Could not save your services.");
    }
    return { ok: true };
  });
