import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

export const getMyContext = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { supabase, userId } = context;
    const { ensureUsage } = await import("./usage.server");
    const [profileRes, servicesRes, usage, subRes] = await Promise.all([
      supabase.from("profiles").select("*").eq("id", userId).maybeSingle(),
       supabase.from("user_services").select("service_name,description,ideal_customer,problems_solved,typical_pricing,proof").eq("user_id", userId),
      ensureUsage(userId),
      supabase.from("subscriptions").select("*").eq("user_id", userId).maybeSingle(),
    ]);

    const { getEntitlement } = await import("./entitlements.server");
    const ent = await getEntitlement(supabase, userId);
    return {
      profile: profileRes.data,
      services: (servicesRes.data ?? []).map((s) => s.service_name),
       serviceCards: servicesRes.data ?? [],
      usage,
      subscription: subRes.data ?? { plan: "Free", status: "active" },
      plan: ent.plan,
      isAdmin: ent.isAdmin,
      planSource: ent.source,
      billedPlan: ent.billedPlan,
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
    const { enforceRateLimit } = await import("./rate-limit.server");
    await enforceRateLimit(userId, "write");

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
    const { enforceRateLimit } = await import("./rate-limit.server");
    await enforceRateLimit(context.userId, "write");
    const allowed = [
      "full_name",
      "agency_name",
      "website",
      "country",
      "outreach_tone",
      "outreach_length",
      "target_markets",
      "agency_description",
    ] as const;
    const patch: Partial<Record<(typeof allowed)[number], string>> = {};
    const raw = data as Record<string, unknown>;
    for (const k of allowed) {
      const v = raw[k];
      if (typeof v === "string") patch[k] = v.slice(0, 2000);
    }
    const { error } = await context.supabase
      .from("profiles")
      .update(patch)
      .eq("id", context.userId);
    if (error) throw new Error("Could not save your profile.");
    return { ok: true };
  });

export const updateServices = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: { services: string[] }) => input)
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;
    const { enforceRateLimit } = await import("./rate-limit.server");
    await enforceRateLimit(userId, "write");
    await supabase.from("user_services").delete().eq("user_id", userId);
    if (data.services.length) {
      const { error } = await supabase
        .from("user_services")
        .insert(data.services.slice(0, 20).map((s) => ({ user_id: userId, service_name: s })));
      if (error) throw new Error("Could not save your services.");
    }
    return { ok: true };
  });

export const saveAgencyContext = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: { context: Record<string, string>; services: { service_name: string; description: string; ideal_customer: string; problems_solved: string; typical_pricing: string; proof: string }[] }) => input)
  .handler(async ({ data, context }) => {
    const { enforceRateLimit } = await import("./rate-limit.server");
    await enforceRateLimit(context.userId, "write");
    const allowed = ["industries", "company_sizes", "locations", "business_types", "target_roles", "revenue_range", "technology_signals", "excluded_industries", "differentiators", "value_proposition", "offers", "guarantees", "case_studies", "proof_points", "client_results", "preferred_cta", "formality", "aggressiveness", "personalization", "words_to_avoid", "phrases_to_avoid", "example_messages"];
    const clean = Object.fromEntries(allowed.map((key) => [key, String(data.context[key] ?? "").slice(0, 2000)]));
    const { error: profileError } = await context.supabase.from("profiles").update({ ai_context: clean }).eq("id", context.userId);
    if (profileError) throw new Error("Could not save AI context.");
    const rows = data.services.slice(0, 20).filter((s) => s.service_name.trim()).map((s) => ({ user_id: context.userId, service_name: s.service_name.trim().slice(0, 120), description: s.description.slice(0, 1000), ideal_customer: s.ideal_customer.slice(0, 500), problems_solved: s.problems_solved.slice(0, 1000), typical_pricing: s.typical_pricing.slice(0, 200), proof: s.proof.slice(0, 1000) }));
    const { data: current, error: readError } = await context.supabase.from("user_services").select("id,service_name").eq("user_id", context.userId);
    if (readError) throw new Error("Could not load services.");
    for (const row of rows) {
      const existing = current?.find((item) => item.service_name === row.service_name);
      const result = existing
        ? await context.supabase.from("user_services").update(row).eq("id", existing.id).eq("user_id", context.userId)
        : await context.supabase.from("user_services").insert(row);
      if (result.error) throw new Error("Could not save services.");
    }
    const removedIds = (current ?? []).filter((item) => !rows.some((row) => row.service_name === item.service_name)).map((item) => item.id);
    if (removedIds.length) {
      const { error } = await context.supabase.from("user_services").delete().eq("user_id", context.userId).in("id", removedIds);
      if (error) throw new Error("Could not remove services.");
    }
    return { ok: true };
  });
