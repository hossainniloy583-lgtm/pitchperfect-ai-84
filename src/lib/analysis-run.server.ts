import type { ScopeInput } from "./rover-scope";

/** Shared server-only analysis body used by interactive and durable bulk runs. */
export async function runProspectAnalysis(
  data: { prospect_id: string; request_id?: string | undefined; scope?: ScopeInput },
  context: { supabase: any; userId: string; resolvedScope?: any; background?: boolean },
) {
    const { userId } = context;
    const { resolveScope, applyScope, scopedInsertValues, chargeUsage } = await import("./rover-scope.server");
    const r = context.resolvedScope ?? await resolveScope(context, data.scope, "edit");
    const supabase = r.write;
    const client = r.scope.kind === "client";
    const { enforceRateLimit } = await import("./rate-limit.server");
    if (!context.background) await enforceRateLimit(userId, "analyze", "You're running analyses very quickly. Please wait a moment and try again.");

    const { callAi, extractJson, validateReport, ANALYST_SYSTEM_PROMPT, DEFAULT_MODEL, AiError } =
      await import("./ai.server");
    const { fetchSiteSnapshot } = await import("./scrape.server");
    const { buildAnalysisPrompt } = await import("./analysis.server");
    const { UsageError } = await import("./usage.server");

    const { data: prospect } = await applyScope(r.read.from("prospects").select("*").eq("id", data.prospect_id), r.scope, userId).maybeSingle();
    if (!prospect) throw new Error("Prospect not found.");

    const requestId = typeof data.request_id === "string" && data.request_id.length <= 100 ? data.request_id : crypto.randomUUID();
    try {
      return await chargeUsage(r.scope, userId, "analysis", `analysis:${requestId}`, prospect.id, async () => {

    const [profileRes, servicesRes] = await Promise.all([
      context.supabase.from("profiles").select("*").eq("id", userId).maybeSingle(),
       import("./offers.server").then((m) => m.loadOffersForProspect(r.read, userId, prospect.workspace_id ?? null, r.scope)).then((data) => ({ data })),
    ]);
    const profile = client && profileRes.data ? { ...profileRes.data, ai_context: {}, scoring_weights: null } : profileRes.data;
    const { getKnowledgeContext, recordKnowledgeUse } = await import("./knowledge-context.server");
    const knowledge = await getKnowledgeContext({ db: r.read as never, scope: r.scope, userId, workspaceId: prospect.workspace_id ?? null, task: "analysis", query: [prospect.business_name, prospect.industry, prospect.city, prospect.country, prospect.notes].filter(Boolean).join(" ") });
    const { clientPlaybookPrompt } = await import("./client-playbooks.server");
    const playbook = await clientPlaybookPrompt(r.scope);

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
      const raw = await callAi({ system: ANALYST_SYSTEM_PROMPT, user: [prompt, knowledge.prompt, playbook].filter(Boolean).join("\n\n"), json: true });
      report = validateReport(extractJson(raw));
      const { filterRecommendations } = await import("./offers");
      const titles = (servicesRes.data ?? []).map((x) => x.service_name);
      const { kept, outside } = filterRecommendations(report.recommended_services, titles);
      report = { ...report, recommended_services: kept, ideas_outside_offers: outside, offers_used: titles };
    } catch (err) {
      if (err instanceof AiError && err.code === "rate_limit") throw new Error("RATE_LIMIT");
      if (err instanceof AiError && err.code === "credits") throw new Error("AI_CREDITS");
      console.error("analysis failed", err);
      throw new Error("ANALYSIS_FAILED");
    }

    // Phase 4: structured evidence + transparent, reproducible score.
    const { normalizeEvidence } = await import("./evidence");
    const { computeScore, priorityFor } = await import("./scoring");
    const sourceText = snapshot?.ok ? [snapshot.title, snapshot.description, ...(snapshot.headings ?? []), ...(snapshot.navigation ?? []), ...(snapshot.ctas ?? []), ...(snapshot.contact ?? []), snapshot.textSample].join(" \n ") : "";
    const evidenceItems = normalizeEvidence(report.observations, { fetchedUrls: snapshot?.ok ? snapshot.fetchedUrls ?? [] : [], sourceText, fetchedAt: snapshot?.ok ? snapshot.fetchedAt ?? null : null });
    let weightsRaw: unknown = (profile as any)?.scoring_weights ?? null;
    if (prospect.workspace_id && !client) {
      const { data: ws } = await supabase.from("client_workspaces").select("score_weights").eq("id", prospect.workspace_id).eq("user_id", userId).maybeSingle();
      if (ws?.score_weights) weightsRaw = ws.score_weights;
    }
    const breakdown = computeScore(report.score_components as never, weightsRaw, evidenceItems);
    const finalReport = { ...report, model_opportunity_score: report.opportunity_score, opportunity_score: breakdown.score, priority: priorityFor(breakdown.score), evidence_items: evidenceItems, score_breakdown: breakdown, rubric_version: breakdown.rubric_version };
    report = finalReport as typeof report;

    const { data: analysis, error: insertErr } = await supabase
      .from("analyses")
      .insert({
        ...scopedInsertValues(r.scope, userId),
        prospect_id: prospect.id,
        business_summary: report.business_summary,
        executive_summary: report.executive_summary,
        analysis_json: report as unknown as never,
        website_fetched: Boolean(snapshot?.ok),
        model: DEFAULT_MODEL,
        used_knowledge: knowledge.ids,
      })
      .select()
      .single();
    if (insertErr) throw new Error("ANALYSIS_FAILED");
    await recordKnowledgeUse(userId, "analysis", analysis.id, knowledge.ids);

    await applyScope(supabase
      .from("prospects")
      .update({
        opportunity_score: report.opportunity_score,
        confidence_score: report.confidence_score,
        priority: report.priority,
        top_opportunity: report.top_opportunities[0]?.title ?? null,
        recommended_service: report.recommended_services[0]?.service ?? null,
        status: prospect.status === "New" ? "Reviewed" : prospect.status,
      })
      .eq("id", prospect.id), r.scope, userId);

    const { getEntitlement } = await import("./entitlements.server");
    const { channelAllowed } = await import("./plans");
    const ent = await getEntitlement(context.supabase, userId);
    const { checkClaims } = await import("./claim-check");
    const { loadClaimContext } = await import("./claim-check.server");
    const claimCtx = await loadClaimContext(r.read as never, userId, prospect.id, report as never, r.scope);
    for (const [channel, content] of Object.entries(report.outreach)) {
      if (!content || !channelAllowed(ent.plan, channel)) continue;
      const verification = checkClaims(content, claimCtx);
      const { data: saved } = await supabase.from("outreach_messages").upsert(
        {
          ...scopedInsertValues(r.scope, userId),
          prospect_id: prospect.id,
          channel,
          content,
          tone: profile?.outreach_tone ?? "Professional",
          verification: verification as never,
          used_knowledge: knowledge.ids,
        },
        { onConflict: "prospect_id,channel" },
      ).select("id").maybeSingle();
      if (saved) await recordKnowledgeUse(userId, "outreach", saved.id, knowledge.ids);
      const { verifyOutreach } = await import("./verify/verify.server");
      await verifyOutreach(userId, prospect.id, channel, true, false, r.scope).catch((e) => console.error("verify outreach failed", e instanceof Error ? e.message : "unknown"));
    }

    return { charge: true, value: { analysis_id: analysis.id, website_fetched: Boolean(snapshot?.ok) } };
      });
    } catch (e) {
      if (e instanceof UsageError) throw new Error(e.code === "over_limit" ? "NO_CREDITS" : e.code === "in_progress" ? "ANALYSIS_IN_PROGRESS" : "ANALYSIS_ALREADY_RUN");
      throw e;
    }
}
