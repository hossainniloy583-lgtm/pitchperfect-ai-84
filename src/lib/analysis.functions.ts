import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { z } from "zod";
import { scopeInput } from "./rover-scope";

const uuid = z.string().uuid();
const channel = z.string().trim().min(1).max(40);
const requestId = z.string().max(1000).optional();

// Agency A1/A2: optional `scope`. Client scope = that client's prospect, offers, proof and org knowledge only;
// never the acting user's personal AI context. Credits: Personal = actor; org scopes = owner's agency pool.

export const analyzeProspect = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: { prospect_id: string; request_id?: string; scope?: { orgId: string; spaceId: string } | null }) =>
    z.object({ prospect_id: uuid, request_id: requestId, scope: scopeInput }).parse(input),
  )
  .handler(async ({ data, context }) => {
    return (await import("./analysis-run.server")).runProspectAnalysis(data, context);
  });

export const regenerateOutreach = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: { prospect_id: string; channel: string; adjustment?: string; request_id?: string; scope?: { orgId: string; spaceId: string } | null }) =>
    z.object({ prospect_id: uuid, channel, adjustment: z.string().max(2000).optional(), request_id: requestId, scope: scopeInput }).parse(input),
  )
  .handler(async ({ data, context }) => {
    const { userId } = context;
    const { resolveScope, applyScope, scopedInsertValues, chargeUsage } = await import("./rover-scope.server");
    const r = await resolveScope(context, data.scope, "edit");
    const supabase = r.write;
    const client = r.scope.kind === "client";
    const { enforceRateLimit } = await import("./rate-limit.server");
    await enforceRateLimit(userId, "outreach", "You're generating messages very quickly. Please wait a moment and try again.");

    const { callAi, AiError } = await import("./ai.server");
    const { OUTREACH_SYSTEM, buildOutreachPrompt, summarizeReport } = await import(
      "./analysis.server"
    );

    const { data: prospect } = await applyScope(r.read.from("prospects").select("*").eq("id", data.prospect_id), r.scope, userId).maybeSingle();
    if (!prospect) throw new Error("Prospect not found.");

    const { getEntitlement } = await import("./entitlements.server");
    const { channelAllowed } = await import("./plans");
    const { UsageError } = await import("./usage.server");
    const ent = await getEntitlement(context.supabase, userId);
    if (!channelAllowed(ent.plan, data.channel)) throw new Error("UPGRADE_REQUIRED:all_channels");
    const requestId = typeof data.request_id === "string" && data.request_id.length <= 100 ? data.request_id : crypto.randomUUID();
    try {
      return await chargeUsage(r.scope, userId, "outreach", `outreach:${requestId}`, prospect.id, async () => {

    const [analysisRes, profileRes, servicesRes, currentRes] = await Promise.all([
      applyScope(r.read.from("analyses").select("analysis_json").eq("prospect_id", prospect.id), r.scope, userId)
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle(),
      context.supabase.from("profiles").select("*").eq("id", userId).maybeSingle(),
       import("./offers.server").then((m) => m.loadOffersForProspect(r.read, userId, prospect.workspace_id ?? null, r.scope)).then((data) => ({ data })),
      applyScope(r.read.from("outreach_messages").select("content").eq("prospect_id", prospect.id), r.scope, userId)
        .eq("channel", data.channel)
        .maybeSingle(),
    ]);

    if (!analysisRes.data) throw new Error("Run an analysis for this prospect first.");
    const profile = client && profileRes.data ? { ...profileRes.data, ai_context: {} } : profileRes.data;
    const { getKnowledgeContext, recordKnowledgeUse } = await import("./knowledge-context.server");
    const knowledge = await getKnowledgeContext({ db: r.read as never, scope: r.scope, userId, workspaceId: prospect.workspace_id ?? null, task: "outreach", query: [prospect.business_name, prospect.industry, data.channel, data.adjustment, prospect.recommended_service].filter(Boolean).join(" ") });
    const { outreachKnowledgeNote } = await import("./knowledge-context");
    const { clientPlaybookPrompt } = await import("./client-playbooks.server");
    const playbook = await clientPlaybookPrompt(r.scope);

    const prompt = buildOutreachPrompt({
      channel: data.channel,
      businessName: prospect.business_name,
      industry: prospect.industry,
      location: [prospect.city, prospect.country].filter(Boolean).join(", "),
      reportSummary: summarizeReport((analysisRes.data as { analysis_json: unknown }).analysis_json as Record<string, unknown>),
      services: (servicesRes.data ?? []).map((s) => s.service_name),
      agencyName: profile?.agency_name ?? null,
      tone: profile?.outreach_tone ?? "Professional",
      length: profile?.outreach_length ?? "Medium",
      current: currentRes.data?.content ?? null,
      adjustment: data.adjustment ?? null,
       aiContext: profile?.ai_context ?? {},
       serviceDetails: servicesRes.data ?? [],
    }) + outreachKnowledgeNote(knowledge) + (playbook ? `\n\n${playbook}` : "");

    let content: string;
    let verification;
    try {
      const { checkClaims, revisionNote } = await import("./claim-check");
      const { loadClaimContext } = await import("./claim-check.server");
      const claimCtx = await loadClaimContext(r.read as never, userId, prospect.id, (analysisRes.data as { analysis_json: unknown } | null)?.analysis_json as never, r.scope);
      const clean = (raw: string) => raw.trim().replace(/^```[a-z]*\n?/i, "").replace(/```$/, "").trim();
      content = clean(await callAi({ system: OUTREACH_SYSTEM, user: prompt }));
      verification = { ...checkClaims(content, claimCtx), rounds: 1 };
      if (verification.verdict === "fail") {
        content = clean(await callAi({ system: OUTREACH_SYSTEM, user: `${prompt}\n\nVerifier rejected these sentences. Rewrite the message without them, using truthful conditional offers:\n${revisionNote(verification)}\n\nPrevious draft:\n<<<\n${content}\n>>>` }));
        verification = { ...checkClaims(content, claimCtx), rounds: 2 };
      }
    } catch (err) {
      if (err instanceof AiError && err.code === "rate_limit") throw new Error("RATE_LIMIT");
      console.error("outreach failed", err);
      throw new Error("OUTREACH_FAILED");
    }

    const { error } = await supabase.from("outreach_messages").upsert(
      {
        ...scopedInsertValues(r.scope, userId),
        prospect_id: prospect.id,
        channel: data.channel,
        content,
        tone: profile?.outreach_tone ?? "Professional",
        verification: verification as never,
        used_knowledge: knowledge.ids,
      },
      { onConflict: "prospect_id,channel" },
    );
    if (error) throw new Error("Could not save the message.");
    { const { data: row } = await applyScope(r.read.from("outreach_messages").select("id").eq("prospect_id", prospect.id), r.scope, userId).eq("channel", data.channel).maybeSingle(); await recordKnowledgeUse(userId, "outreach", (row as { id: string } | null)?.id ?? null, knowledge.ids); }
    { const { verifyOutreach } = await import("./verify/verify.server"); await verifyOutreach(userId, prospect.id, data.channel, true, false, r.scope).catch((e) => console.error("verify outreach failed", e instanceof Error ? e.message : "unknown")); }
    return { charge: true, value: { content, verification, used_knowledge: knowledge.ids } };
      });
    } catch (e) {
      if (e instanceof UsageError) throw new Error(e.code === "over_limit" ? "OUTREACH_LIMIT" : "OUTREACH_FAILED");
      throw e;
    }
  });

export const saveOutreach = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: { prospect_id: string; channel: string; content: string; scope?: { orgId: string; spaceId: string } | null }) =>
    z.object({ prospect_id: uuid, channel, content: z.string().max(50000), scope: scopeInput }).parse(input),
  )
  .handler(async ({ data, context }) => {
    const { enforceRateLimit } = await import("./rate-limit.server");
    await enforceRateLimit(context.userId, "write");
    const { resolveScope, applyScope, scopedInsertValues, prospectInScope } = await import("./rover-scope.server");
    const r = await resolveScope(context, data.scope, "edit");
    await prospectInScope(r, data.prospect_id, "id");
    const client = r.scope.kind === "client";
    const { getEntitlement } = await import("./entitlements.server");

    const { channelAllowed } = await import("./plans");
    const ent = await getEntitlement(context.supabase, context.userId);
    if (!channelAllowed(ent.plan, data.channel)) throw new Error("UPGRADE_REQUIRED:all_channels");
    const { checkClaims } = await import("./claim-check");
    const { loadClaimContext } = await import("./claim-check.server");
    const verification = checkClaims(data.content.slice(0, 8000), await loadClaimContext(r.read as never, context.userId, data.prospect_id, null, r.scope));
    const { data: beforeRow } = await applyScope(r.read.from("outreach_messages").select("content,user_id").eq("prospect_id", data.prospect_id), r.scope, context.userId).eq("channel", data.channel).maybeSingle();
    const before = beforeRow as { content: string; user_id: string } | null;
    const { error } = await r.write.from("outreach_messages").upsert(
      {
        ...scopedInsertValues(r.scope, before?.user_id ?? context.userId),
        prospect_id: data.prospect_id,
        channel: data.channel,
        content: data.content.slice(0, 8000),
        verification: verification as never,
      },
      { onConflict: "prospect_id,channel" },
    );
    if (error) throw new Error("Could not save the message.");
    if (!client && before?.content && before.content !== data.content) {
      const { learnFromDraftEdit } = await import("./knowledge-learning.server");
      await learnFromDraftEdit(context.userId, "writer", null, before.content, data.content.slice(0, 8000), { prospectId: data.prospect_id }).catch(() => {});
    }
    { const { verifyOutreach } = await import("./verify/verify.server"); await verifyOutreach(context.userId, data.prospect_id, data.channel, true, false, r.scope).catch((e) => console.error("verify outreach failed", e instanceof Error ? e.message : "unknown")); }
    return { ok: true, verification };
  });
