import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

export const analyzeProspect = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: { prospect_id: string; request_id?: string }) => input)
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;
    const { enforceRateLimit } = await import("./rate-limit.server");
    await enforceRateLimit(userId, "analyze", "You're running analyses very quickly. Please wait a moment and try again.");

    const { callAi, extractJson, validateReport, ANALYST_SYSTEM_PROMPT, DEFAULT_MODEL, AiError } =
      await import("./ai.server");
    const { fetchSiteSnapshot } = await import("./scrape.server");
    const { buildAnalysisPrompt } = await import("./analysis.server");
    const { chargeOnce, UsageError } = await import("./usage.server");

    const { data: prospect } = await supabase
      .from("prospects")
      .select("*")
      .eq("id", data.prospect_id)
      .eq("user_id", userId)
      .maybeSingle();
    if (!prospect) throw new Error("Prospect not found.");

    const requestId = typeof data.request_id === "string" && data.request_id.length <= 100 ? data.request_id : crypto.randomUUID();
    try {
      return await chargeOnce(userId, "analysis", `analysis:${requestId}`, prospect.id, async () => {

    const [profileRes, servicesRes] = await Promise.all([
      supabase.from("profiles").select("*").eq("id", userId).maybeSingle(),
       supabase.from("user_services").select("service_name,description,ideal_customer,problems_solved,typical_pricing,proof").eq("user_id", userId),
    ]);
    const profile = profileRes.data;

    const snapshot = prospect.website ? await fetchSiteSnapshot(prospect.website) : null;

    const prompt = buildAnalysisPrompt(
      {
        business_name: prospect.business_name,
        industry: prospect.industry,
        country: prospect.country,
        city: prospect.city,
        website: prospect.website,
        instagram: prospect.instagram,
        facebook: prospect.facebook,
        linkedin: prospect.linkedin,
        notes: prospect.notes,
      },
      {
        services: (servicesRes.data ?? []).map((s) => s.service_name),
        account_type: profile?.account_type ?? null,
        agency_name: profile?.agency_name ?? null,
        target_markets: profile?.target_markets ?? null,
        agency_description: profile?.agency_description ?? null,
        outreach_tone: profile?.outreach_tone ?? "Professional",
        outreach_length: profile?.outreach_length ?? "Medium",
         ai_context: profile?.ai_context ?? {},
         service_details: servicesRes.data ?? [],
      },
      snapshot,
    );

    let report;
    try {
      const raw = await callAi({ system: ANALYST_SYSTEM_PROMPT, user: prompt, json: true });
      report = validateReport(extractJson(raw));
    } catch (err) {
      if (err instanceof AiError && err.code === "rate_limit") throw new Error("RATE_LIMIT");
      if (err instanceof AiError && err.code === "credits") throw new Error("AI_CREDITS");
      console.error("analysis failed", err);
      throw new Error("ANALYSIS_FAILED");
    }

    const { data: analysis, error: insertErr } = await supabase
      .from("analyses")
      .insert({
        prospect_id: prospect.id,
        user_id: userId,
        business_summary: report.business_summary,
        executive_summary: report.executive_summary,
        analysis_json: report as unknown as never,
        website_fetched: Boolean(snapshot?.ok),
        model: DEFAULT_MODEL,
      })
      .select()
      .single();
    if (insertErr) throw new Error("ANALYSIS_FAILED");

    await supabase
      .from("prospects")
      .update({
        opportunity_score: report.opportunity_score,
        confidence_score: report.confidence_score,
        priority: report.priority,
        top_opportunity: report.top_opportunities[0]?.title ?? null,
        recommended_service: report.recommended_services[0]?.service ?? null,
        status: prospect.status === "New" ? "Reviewed" : prospect.status,
      })
      .eq("id", prospect.id)
      .eq("user_id", userId);

    const { getEntitlement } = await import("./entitlements.server");
    const { channelAllowed } = await import("./plans");
    const ent = await getEntitlement(supabase, userId);
    for (const [channel, content] of Object.entries(report.outreach)) {
      if (!content || !channelAllowed(ent.plan, channel)) continue;
      await supabase.from("outreach_messages").upsert(
        {
          user_id: userId,
          prospect_id: prospect.id,
          channel,
          content,
          tone: profile?.outreach_tone ?? "Professional",
        },
        { onConflict: "prospect_id,channel" },
      );
    }

    return { charge: true, value: { analysis_id: analysis.id, website_fetched: Boolean(snapshot?.ok) } };
      });
    } catch (e) {
      if (e instanceof UsageError) throw new Error(e.code === "over_limit" ? "NO_CREDITS" : e.code === "in_progress" ? "ANALYSIS_IN_PROGRESS" : "ANALYSIS_ALREADY_RUN");
      throw e;
    }
  });

export const regenerateOutreach = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: { prospect_id: string; channel: string; adjustment?: string; request_id?: string }) => input)
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;
    const { enforceRateLimit } = await import("./rate-limit.server");
    await enforceRateLimit(userId, "outreach", "You're generating messages very quickly. Please wait a moment and try again.");

    const { callAi, AiError } = await import("./ai.server");
    const { OUTREACH_SYSTEM, buildOutreachPrompt, summarizeReport } = await import(
      "./analysis.server"
    );

    const { data: prospect } = await supabase
      .from("prospects")
      .select("*")
      .eq("id", data.prospect_id)
      .eq("user_id", userId)
      .maybeSingle();
    if (!prospect) throw new Error("Prospect not found.");

    const { getEntitlement } = await import("./entitlements.server");
    const { channelAllowed } = await import("./plans");
    const { chargeOnce, UsageError } = await import("./usage.server");
    const ent = await getEntitlement(supabase, userId);
    if (!channelAllowed(ent.plan, data.channel)) throw new Error("UPGRADE_REQUIRED:all_channels");
    const requestId = typeof data.request_id === "string" && data.request_id.length <= 100 ? data.request_id : crypto.randomUUID();
    try {
      return await chargeOnce(userId, "outreach", `outreach:${requestId}`, prospect.id, async () => {

    const [analysisRes, profileRes, servicesRes, currentRes] = await Promise.all([
      supabase
        .from("analyses")
        .select("analysis_json")
        .eq("prospect_id", prospect.id)
        .eq("user_id", userId)
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle(),
      supabase.from("profiles").select("*").eq("id", userId).maybeSingle(),
       supabase.from("user_services").select("service_name,description,ideal_customer,problems_solved,typical_pricing,proof").eq("user_id", userId),
      supabase
        .from("outreach_messages")
        .select("content")
        .eq("prospect_id", prospect.id)
        .eq("user_id", userId)
        .eq("channel", data.channel)
        .maybeSingle(),
    ]);

    if (!analysisRes.data) throw new Error("Run an analysis for this prospect first.");
    const profile = profileRes.data;

    const prompt = buildOutreachPrompt({
      channel: data.channel,
      businessName: prospect.business_name,
      industry: prospect.industry,
      location: [prospect.city, prospect.country].filter(Boolean).join(", "),
      reportSummary: summarizeReport(analysisRes.data.analysis_json as Record<string, unknown>),
      services: (servicesRes.data ?? []).map((s) => s.service_name),
      agencyName: profile?.agency_name ?? null,
      tone: profile?.outreach_tone ?? "Professional",
      length: profile?.outreach_length ?? "Medium",
      current: currentRes.data?.content ?? null,
      adjustment: data.adjustment ?? null,
       aiContext: profile?.ai_context ?? {},
       serviceDetails: servicesRes.data ?? [],
    });

    let content: string;
    try {
      const raw = await callAi({ system: OUTREACH_SYSTEM, user: prompt });
      content = raw.trim().replace(/^```[a-z]*\n?/i, "").replace(/```$/, "").trim();
    } catch (err) {
      if (err instanceof AiError && err.code === "rate_limit") throw new Error("RATE_LIMIT");
      console.error("outreach failed", err);
      throw new Error("OUTREACH_FAILED");
    }

    const { error } = await supabase.from("outreach_messages").upsert(
      {
        user_id: userId,
        prospect_id: prospect.id,
        channel: data.channel,
        content,
        tone: profile?.outreach_tone ?? "Professional",
      },
      { onConflict: "prospect_id,channel" },
    );
    if (error) throw new Error("Could not save the message.");
    return { charge: true, value: { content } };
      });
    } catch (e) {
      if (e instanceof UsageError) throw new Error(e.code === "over_limit" ? "OUTREACH_LIMIT" : "OUTREACH_FAILED");
      throw e;
    }
  });

export const saveOutreach = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: { prospect_id: string; channel: string; content: string }) => input)
  .handler(async ({ data, context }) => {
    const { enforceRateLimit } = await import("./rate-limit.server");
    await enforceRateLimit(context.userId, "write");
    const { getEntitlement } = await import("./entitlements.server");

    const { channelAllowed } = await import("./plans");
    const ent = await getEntitlement(context.supabase, context.userId);
    if (!channelAllowed(ent.plan, data.channel)) throw new Error("UPGRADE_REQUIRED:all_channels");
    const { error } = await context.supabase.from("outreach_messages").upsert(
      {
        user_id: context.userId,
        prospect_id: data.prospect_id,
        channel: data.channel,
        content: data.content.slice(0, 8000),
      },
      { onConflict: "prospect_id,channel" },
    );
    if (error) throw new Error("Could not save the message.");
    return { ok: true };
  });
