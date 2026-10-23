import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { getEntitlement } from "@/lib/entitlements.server";
import { hasFeature } from "@/lib/plans";
import { stageChangePatch } from "@/lib/pipeline";

export const listProspects = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { data, error } = await context.supabase
      .from("prospects")
      .select("*")
      .eq("user_id", context.userId)
      .order("created_at", { ascending: false });
    if (error) throw new Error("Could not load your prospects.");
    return data ?? [];
  });

export const getProspect = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: { id: string }) => input)
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;
    const { data: prospect, error } = await supabase
      .from("prospects")
      .select("*")
      .eq("id", data.id)
      .eq("user_id", userId)
      .maybeSingle();
    if (error || !prospect) throw new Error("Prospect not found.");

    const [analysesRes, outreachRes, notesRes] = await Promise.all([
      supabase
        .from("analyses")
        .select("*")
        .eq("prospect_id", data.id)
        .eq("user_id", userId)
        .order("created_at", { ascending: false }),
      supabase
        .from("outreach_messages")
        .select("*")
        .eq("prospect_id", data.id)
        .eq("user_id", userId),
      supabase
        .from("prospect_notes")
        .select("*")
        .eq("prospect_id", data.id)
        .eq("user_id", userId)
        .order("created_at", { ascending: false }),
    ]);

    // Full report bodies are a paid feature: without the entitlement, return
    // only report metadata (dates, model, fetch status) — never the content.
    const ent = await getEntitlement(supabase, userId);
    const canReadFullReport = hasFeature(ent.plan, "full_report");
    const analyses = (analysesRes.data ?? []).map((a) =>
      canReadFullReport
        ? a
        : {
            id: a.id,
            prospect_id: a.prospect_id,
            user_id: a.user_id,
            business_summary: null,
            executive_summary: null,
            analysis_json: null,
            website_fetched: a.website_fetched,
            model: a.model,
            created_at: a.created_at,
          },
    );

    return {
      prospect,
      analyses,
      outreach: outreachRes.data ?? [],
      notes: notesRes.data ?? [],
    };
  });

export const createProspect = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(
    (input: {
      business_name: string;
      industry: string;
      country?: string;
      city?: string;
      website?: string;
      instagram?: string;
      facebook?: string;
      linkedin?: string;
      notes?: string;
    }) => {
      if (!input.business_name?.trim()) throw new Error("Business name is required.");
      if (!input.industry?.trim()) throw new Error("Industry is required.");
      return input;
    },
  )
  .handler(async ({ data, context }) => {
    const { enforceRateLimit } = await import("./rate-limit.server");
    await enforceRateLimit(context.userId, "heavy_write");

    const { data: row, error } = await context.supabase
      .from("prospects")
      .insert({
        user_id: context.userId,
        business_name: data.business_name.trim().slice(0, 200),
        industry: data.industry,
        country: data.country || null,
        city: data.city?.trim() || null,
        website: data.website || null,
        instagram: data.instagram || null,
        facebook: data.facebook || null,
        linkedin: data.linkedin || null,
        notes: data.notes?.slice(0, 2000) || null,
      })
      .select()
      .single();
    if (error) throw new Error("Could not save this prospect.");
    return row;
  });

export const updateProspect = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(
    (input: { id: string; patch: Record<string, string | null> }) => input,
  )
  .handler(async ({ data, context }) => {
    const { enforceRateLimit } = await import("./rate-limit.server");
    await enforceRateLimit(context.userId, "write");

    const allowed = [
      "business_name",
      "industry",
      "country",
      "city",
      "website",
      "instagram",
      "facebook",
      "linkedin",
      "notes",
      "status",
      "owner_label",
      "next_action",
      "next_action_due",
      "outcome",
      "outcome_reason",
    ];
    const patch: Record<string, string | number | null> = {};
    for (const [k, v] of Object.entries(data.patch)) if (allowed.includes(k)) patch[k] = typeof v === "string" ? v.slice(0, 2000) : v;
    if (typeof patch["outcome"] === "string" && patch["outcome"] && !["won", "lost", "no_decision"].includes(patch["outcome"])) throw new Error("Unknown outcome.");
    if (typeof patch["next_action_due"] === "string" && patch["next_action_due"] && Number.isNaN(Date.parse(patch["next_action_due"]))) throw new Error("Invalid due date.");
    const previous = typeof patch["status"] === "string"
      ? await context.supabase.from("prospects").select("status").eq("id", data.id).eq("user_id", context.userId).maybeSingle()
      : null;

    if (typeof patch["status"] === "string" && previous?.data) {
      Object.assign(patch, stageChangePatch(previous.data.status, patch["status"]));
    }
    const { error } = await context.supabase
      .from("prospects")
      .update(patch as never)
      .eq("id", data.id)
      .eq("user_id", context.userId);
    if (error) throw new Error("Could not update this prospect.");
    if (typeof patch["status"] === "string" && previous?.data?.status !== patch["status"]) {
      await context.supabase.from("prospect_activities").insert({ user_id: context.userId, prospect_id: data.id, kind: "stage", detail: `Moved to ${patch["status"]}` });
    }
    return { ok: true };
  });

export const deleteProspect = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: { id: string }) => input)
  .handler(async ({ data, context }) => {
    const { enforceRateLimit } = await import("./rate-limit.server");
    await enforceRateLimit(context.userId, "write");

    const { error } = await context.supabase
      .from("prospects")
      .delete()
      .eq("id", data.id)
      .eq("user_id", context.userId);
    if (error) throw new Error("Could not delete this prospect.");
    return { ok: true };
  });

export const addNote = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: { prospect_id: string; content: string }) => input)
  .handler(async ({ data, context }) => {
    const { enforceRateLimit } = await import("./rate-limit.server");
    await enforceRateLimit(context.userId, "write");
    if (!data.content.trim()) throw new Error("Note cannot be empty.");

    const { data: row, error } = await context.supabase
      .from("prospect_notes")
      .insert({
        prospect_id: data.prospect_id,
        user_id: context.userId,
        content: data.content.trim().slice(0, 4000),
      })
      .select()
      .single();
    if (error) throw new Error("Could not save this note.");
    return row;
  });

export const deleteNote = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: { id: string }) => input)
  .handler(async ({ data, context }) => {
    const { enforceRateLimit } = await import("./rate-limit.server");
    await enforceRateLimit(context.userId, "write");

    const { error } = await context.supabase
      .from("prospect_notes")
      .delete()
      .eq("id", data.id)
      .eq("user_id", context.userId);
    if (error) throw new Error("Could not delete this note.");
    return { ok: true };
  });

export const listOutreach = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { data, error } = await context.supabase
      .from("outreach_messages")
      .select("*, prospects(business_name, industry)")
      .eq("user_id", context.userId)
      .order("created_at", { ascending: false });
    if (error) throw new Error("Could not load your outreach.");
    return data ?? [];
  });
