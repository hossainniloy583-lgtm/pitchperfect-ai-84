import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { SOURCE_KINDS, type CourtVerdict, type SourceKind } from "./verify/verify";

const uuid = z.string().uuid();
type Ctx = { supabase: unknown; userId: string };
// Agency A1b: every court surface runs in the browser's current account (or an explicit one) via resolveScope.
async function scopeFor(context: Ctx, action: "read" | "create" | "edit" | "delete" = "read") {
  const { resolveScope, applyScope, scopedInsertValues } = await import("./rover-scope.server");
  const r = await resolveScope(context, undefined, action);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const own = <Q,>(q: Q): any => applyScope(q, r.scope, context.userId);
  return { r, own, cols: () => scopedInsertValues(r.scope, context.userId) };
}
/** Rulebook edits on a client account change the whole agency's rulebook: owners and admins only. */
function assertRulebookEditor(r: { scope: { kind: string }; role: string | null }) {
  if (r.scope.kind === "client" && !["owner", "admin"].includes(r.role ?? "")) throw new Error("Only agency owners and admins can change the agency rulebook.");
}

/** Docket: every verification + pending action approvals. Lazily checks unchecked pending outputs (rule-only, free). */
export const listDocket = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { supabase, userId } = context;
    const { r, own } = await scopeFor(context);
    const scope = r.scope;
    const vs = await import("./verify/verify.server");
    // Approvals have no scope columns: personal = mine on personal missions; client = any on that client's missions.
    const approvals = scope.kind === "client"
      ? supabase.from("agent_action_approvals").select("id,agent_missions!inner(org_id,space_id)").eq("agent_missions.org_id", scope.orgId).eq("agent_missions.space_id", scope.spaceId)
      : supabase.from("agent_action_approvals").select("id,agent_missions!inner(org_id)").eq("user_id", userId).is("agent_missions.org_id", null);
    const [arts, outs, acts, existing] = await Promise.all([
      own(supabase.from("agent_artifacts").select("id").eq("status", "pending").neq("agent", "verifier")).limit(40),
      own(supabase.from("outreach_messages").select("id,prospect_id,channel")).order("updated_at", { ascending: false }).limit(40),
      approvals.eq("status", "pending").in("action_type", ["contact_reveal", "spend_credits", "stage_change"]).limit(40),
      own(supabase.from("verifications").select("source_id")).limit(2000),
    ]);
    const have = new Set(((existing.data ?? []) as { source_id: string }[]).map((x) => x.source_id));
    // Lazy, rule-only backfill in small batches so the docket stays fast; the rest fill in on later loads.
    const todo: (() => Promise<unknown>)[] = [];
    for (const a of (acts.data ?? []) as { id: string }[]) if (!have.has(a.id)) todo.push(() => vs.loadSource(supabase, userId, "action_approval", a.id, scope).then((s) => s && vs.verifyOutput({ userId, sourceKind: "action_approval", sourceId: a.id, prospectId: s.prospect_id, missionId: s.mission_id, body: s.body, kind: s.kind, title: s.title, author: "lead", scope })));
    for (const a of (arts.data ?? []) as { id: string }[]) if (!have.has(a.id)) todo.push(() => vs.verifyArtifact(userId, a.id, false, false, scope));
    for (const o of (outs.data ?? []) as { id: string; prospect_id: string; channel: string }[]) if (!have.has(o.id)) todo.push(() => vs.verifyOutreach(userId, o.prospect_id, o.channel, false, false, scope));
    await Promise.race([Promise.allSettled(todo.slice(0, 6).map((f) => f())), new Promise((res) => setTimeout(res, 4000))]);

    const { data, error } = await own(supabase.from("verifications")
      .select("id,source_kind,source_id,prospect_id,mission_id,kind,title,verdict,status,rounds,author_agent,checked_at,decided_at,verification_findings(severity,resolved)"))
      .neq("status", "superseded").order("checked_at", { ascending: false }).limit(200);
    if (error) { console.error("docket", error.message); throw new Error("Could not load the docket."); }
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const pids = [...new Set(((data ?? []) as any[]).map((v) => v.prospect_id).filter(Boolean))] as string[];
    const names = new Map(((pids.length ? (await own(supabase.from("prospects").select("id,business_name").in("id", pids))).data ?? [] : []) as { id: string; business_name: string }[]).map((p) => [p.id, p.business_name]));
    const today = new Date(); today.setUTCHours(0, 0, 0, 0);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const rows = ((data ?? []) as any[]).map((v: any) => {
      const open = (v.verification_findings ?? []).filter((f: { resolved: string }) => f.resolved === "open");
      return { id: v.id as string, source_kind: v.source_kind as SourceKind, title: v.title as string, prospect: (names.get(v.prospect_id) ?? null) as string | null, prospect_id: v.prospect_id as string | null, mission_id: v.mission_id as string | null, verdict: v.verdict as CourtVerdict, status: v.status as string, rounds: v.rounds as number, author_agent: v.author_agent as string | null, checked_at: v.checked_at as string, criticals: open.filter((f: { severity: string }) => f.severity === "critical").length, warnings: open.filter((f: { severity: string }) => f.severity === "warning").length };
    });
    const checkedToday = rows.filter((r) => r.checked_at >= today.toISOString());
    return { rows, stats: { checkedToday: checkedToday.length, passedToday: checkedToday.filter((r) => r.verdict === "pass").length } };
  });

export const getCase = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { id: string }) => z.object({ id: uuid }).parse(d))
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;
    const { r, own } = await scopeFor(context);
    const { data: v } = await own(supabase.from("verifications").select("*").eq("id", data.id)).maybeSingle();
    if (!v) throw new Error("Case not found in this account.");
    const vs = await import("./verify/verify.server");
    const src = await vs.loadSource(supabase, userId, v.source_kind as SourceKind, v.source_id, r.scope);
    // Findings belong to the case (already checked to be in scope); RLS limits them to readable cases.
    const { data: findings } = await supabase.from("verification_findings").select("id,sentence_index,sentence,rule,severity,reason,suggestion,evidence_ids,origin,resolved,overrule_reason,resolved_at").eq("verification_id", v.id).order("created_at");
    let evidence: import("./evidence").EvidenceItem[] = [];
    if (v.prospect_id) {
      const { data: an } = await own(supabase.from("analyses").select("analysis_json").eq("prospect_id", v.prospect_id)).order("created_at", { ascending: false }).limit(1).maybeSingle();
      const j = (an?.analysis_json ?? {}) as Record<string, unknown>;
      evidence = Array.isArray(j["evidence_items"]) ? (j["evidence_items"] as never) : [];
    }
    const { bodyHash, canApproveCase } = await import("./verify/verify");
    const currentHash = src ? await bodyHash(src.body.slice(0, 8000)) : "";
    const gate = src ? canApproveCase({ verdict: v.verdict as CourtVerdict, body_hash: v.body_hash, status: v.status }, findings ?? [], currentHash) : { allowed: false, reason: "The source was removed." };
    let action: { cost: number; why: string; what: string } | null = null;
    if (v.source_kind === "action_approval" && src) {
      const what = { contact_reveal: "Look up a publicly listed email for this contact.", spend_credits: "Spend credits on the step described below.", stage_change: "Move this prospect to a new pipeline stage." }[src.kind] ?? "Run this agent action.";
      action = { cost: src.kind === "contact_reveal" ? 1 : src.kind === "spend_credits" ? 1 : 0, why: (src as { raw?: string }).raw ?? "", what };
    }
    const [{ data: custom }, { data: attachments }] = await Promise.all([
      r.scope.kind === "client" ? supabase.from("verifier_org_rules").select("id,kind").eq("org_id", r.scope.orgId) : supabase.from("verifier_rules").select("id,kind").eq("user_id", userId),
      supabase.from("proof_attachments").select("finding_id,proof_id,resolved,created_at,proof_items(title,kind)").eq("verification_id", v.id),
    ]);
    return { custom: custom ?? [], attachments: attachments ?? [], verification: v, findings: findings ?? [], evidence, body: src?.body ?? "", sourceVersion: src?.version ?? 0, stale: !!src && currentHash !== v.body_hash, gate, action, prospect: src?.prospect ?? null };
  });

/** Every court decision: approve, reject, send back, overrule, edit, recheck. */
export const courtDecide = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { id: string; action: string; note?: string; findingId?: string; proofId?: string; body?: string; ai?: boolean }) => z.object({
    id: uuid, action: z.enum(["approve", "reject", "send_back", "overrule", "edit", "recheck", "attach_proof", "recheck_evidence"]), note: z.string().max(1000).optional(), findingId: uuid.optional(), proofId: uuid.optional(), body: z.string().min(1).max(8000).optional(), ai: z.boolean().optional(),
  }).parse(d))
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;
    const { enforceRateLimit } = await import("./rate-limit.server");
    await enforceRateLimit(userId, "write");
    const { r, own } = await scopeFor(context, "edit");
    const scope = r.scope;
    const { data: v } = await own(supabase.from("verifications").select("*").eq("id", data.id)).maybeSingle();
    if (!v) throw new Error("Case not found in this account.");
    if (!SOURCE_KINDS.includes(v.source_kind as SourceKind)) throw new Error("Unknown source.");
    const kind = v.source_kind as SourceKind;
    const vs = await import("./verify/verify.server");
    const pure = await import("./verify/verify");
    const { supabaseAdmin: db } = await import("@/integrations/supabase/client.server");
    const src = await vs.loadSource(supabase, userId, kind, v.source_id, scope);
    if (!src) throw new Error("The source was removed.");
    const isArtifact = !["outreach_message", "action_approval"].includes(kind);
    const recheck = async (ai = false) => isArtifact ? vs.verifyArtifact(userId, v.source_id, ai, true, scope) : kind === "outreach_message" ? vs.verifyOutreach(userId, src.prospect_id!, src.kind, ai, true, scope) : null;

    if (data.action === "attach_proof") {
      if (!data.findingId || !data.proofId) throw new Error("Pick a finding and a proof item.");
      const rules = await import("./verify/rules");
      const { data: f } = await supabase.from("verification_findings").select("id,rule,sentence_index,sentence,resolved").eq("id", data.findingId).eq("verification_id", v.id).maybeSingle();
      if (!f || f.resolved !== "open") throw new Error("Finding not open.");
      const kinds = rules.PROOF_FOR_RULE[f.rule];
      if (!kinds) throw new Error("This finding can't be resolved with proof.");
      const { data: proof } = await own(supabase.from("proof_items").select("id,kind,source_url,file_path").eq("id", data.proofId)).maybeSingle();
      if (!proof) throw new Error("Proof not found.");
      if (!kinds.includes(proof.kind as never)) throw new Error(`This finding needs ${kinds.join(" or ").replace(/_/g, " ")} proof.`);
      if (!rules.proofCounts(proof as never)) throw new Error("A testimonial needs a source link or file to count as proof.");
      const { data: att, error: ae } = await db.from("proof_attachments").insert({ user_id: userId, verification_id: v.id, finding_id: f.id, proof_id: proof.id, rule: f.rule }).select("id").single();
      if (ae || !att) throw new Error("Could not attach the proof.");
      const r = await recheck(false);
      // Resolved only if the server rule no longer fires on that sentence.
      const still = (r as { findings?: { rule: string; sentence: string; severity: string }[] } | null)?.findings?.some((x) => x.rule === f.rule && x.sentence === f.sentence) ?? true;
      await db.from("proof_attachments").update({ resolved: !still, new_verification_id: r?.id ?? null }).eq("id", att.id);
      await vs.audit(userId, v.mission_id, still ? "attach_proof_unresolved" : "attach_proof_resolved", `attach_proof:${f.rule}:${kind}`);
      return { ok: true, id: r?.id ?? v.id, resolved: !still, note: still ? "The rule still fails with this proof. Check the name or number matches the draft." : null };
    }
    if (data.action === "recheck_evidence") {
      if (!src.prospect_id) throw new Error("This case has no prospect website to re-check.");
      try { await vs.recheckEvidence(userId, src.prospect_id, v.mission_id, scope); }
      catch (e) { const st = (e as { state?: string }).state; if (st) throw new Error(st === "over_budget" ? "Budget reached — evidence re-check is paused until your limit resets." : "Agents are paused — evidence re-check didn't run."); throw e; }
      const r = await recheck(false);
      await vs.audit(userId, v.mission_id, "recheck", `recheck_evidence:${kind}`);
      return { ok: true, id: r?.id ?? v.id };
    }

    if (data.action === "overrule") {
      if (!data.findingId) throw new Error("Pick a finding.");
      const { data: f } = await supabase.from("verification_findings").select("id,severity,resolved").eq("id", data.findingId).eq("verification_id", v.id).maybeSingle();
      if (!f || f.resolved !== "open") throw new Error("Finding not open.");
      const g = pure.canOverrule(f as never, data.note ?? "");
      if (!g.allowed) throw new Error(g.reason);
      await db.from("verification_findings").update({ resolved: "overruled", overrule_reason: data.note!.trim(), resolved_at: new Date().toISOString(), resolved_by: userId }).eq("id", f.id).eq("severity", "warning");
      const { data: all } = await db.from("verification_findings").select("severity,resolved,sentence_index,rule,origin").eq("verification_id", v.id);
      await db.from("verifications").update({ verdict: pure.computeVerdict((all ?? []) as never, v.verdict === "insufficient_evidence" ? "insufficient_evidence" : null) }).eq("id", v.id);
      await vs.audit(userId, v.mission_id, "overrule", `overrule_warning:${kind}`);
      return { ok: true };
    }
    if (data.action === "edit") {
      if (kind === "action_approval") throw new Error("Edit approvals from Team HQ.");
      if (isArtifact) {
        const { artifactActionForUser } = await import("./channels/actions.server");
        await artifactActionForUser(context, { id: v.source_id, action: "edit", body: data.body });
      } else {
        const { applyScope } = await import("./rover-scope.server");
        const { error } = await applyScope(db.from("outreach_messages").update({ content: data.body!.slice(0, 8000) }).eq("id", v.source_id), scope, userId);
        if (error) throw new Error("Could not save the draft.");
      }
      const r = await recheck();
      await vs.audit(userId, v.mission_id, "recheck", `edit_recheck:${kind}`);
      return { ok: true, id: r?.id ?? v.id };
    }
    if (data.action === "recheck") {
      const r = await recheck(data.ai !== false);
      await vs.audit(userId, v.mission_id, "recheck", `recheck${data.ai ? "_ai" : "_rules"}:${kind}`);
      return { ok: true, id: r?.id ?? v.id, note: (r as { aiNote?: string | null } | null)?.aiNote ?? null };
    }
    if (v.status !== "pending") throw new Error("This case was already decided.");

    if (data.action === "approve") {
      const { data: fs } = await supabase.from("verification_findings").select("severity,resolved").eq("verification_id", v.id);
      const gate = pure.canApproveCase({ verdict: v.verdict as CourtVerdict, body_hash: v.body_hash, status: v.status }, fs ?? [], await pure.bodyHash(src.body.slice(0, 8000)));
      if (!gate.allowed) throw new Error(gate.reason);
      if (kind === "action_approval") {
        const { decideAgentActionForUser } = await import("./channels/actions.server");
        await decideAgentActionForUser(context, { id: v.source_id, version: src.version, action: "approve" });
      } else if (isArtifact) {
        const { artifactActionForUser } = await import("./channels/actions.server");
        await artifactActionForUser(context, { id: v.source_id, action: "approve", version: src.version });
      }
    } else if (data.action === "reject") {
      if (kind === "action_approval") {
        const { decideAgentActionForUser } = await import("./channels/actions.server");
        await decideAgentActionForUser(context, { id: v.source_id, version: src.version, action: "reject", reason: data.note });
      } else if (isArtifact) {
        const { artifactActionForUser } = await import("./channels/actions.server");
        await artifactActionForUser(context, { id: v.source_id, action: "reject", note: data.note });
      }
    } else if (data.action === "send_back") {
      if (!isArtifact) throw new Error("Only Rover Team outputs can go back to the writer. Edit this draft instead.");
      const next = pure.sendBackDecision(v.rounds);
      if (next.action === "escalate") {
        const { scopedInsertValues } = await import("./rover-scope.server");
        await db.from("agent_messages").insert({ ...scopedInsertValues(scope, userId), mission_id: v.mission_id!, agent: "lead", content: `"${v.title}" has used ${pure.MAX_SEND_BACK_ROUNDS} revision rounds. Edit it yourself or reject it.` });
        await vs.audit(userId, v.mission_id, "escalate", `send_back_limit:${kind}`);
        throw new Error(`This draft already used ${pure.MAX_SEND_BACK_ROUNDS} revision rounds. Edit it yourself or reject it.`);
      }
      const { artifactActionForUser } = await import("./channels/actions.server");
      await artifactActionForUser(context, { id: v.source_id, action: "revise", note: data.note });
    }
    const status = data.action === "approve" ? "approved" : data.action === "reject" ? "rejected" : "sent_back";
    await db.from("verifications").update({ status, decided_at: new Date().toISOString(), decided_by: userId, decision_note: data.note?.slice(0, 500) ?? null, ...(data.action === "send_back" ? { rounds: v.rounds + 1 } : {}) }).eq("id", v.id).eq("status", "pending");
    await vs.audit(userId, v.mission_id, data.action, `court_${data.action}:${kind}:v${v.version}`);
    return { ok: true };
  });

// ---------------- Rulebook ----------------
export const getRulebook = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { supabase, userId } = context;
    const { r } = await scopeFor(context);
    const vs = await import("./verify/verify.server");
    const { BUILTIN_RULES, CUSTOM_RULE_LIMITS } = await import("./verify/rules");
    const { getEntitlement } = await import("./entitlements.server");
    const book = await vs.loadRulebook(supabase, userId, r.scope); // client: creates the agency rulebook on first use
    const [{ data: custom }, ent] = await Promise.all([
      r.scope.kind === "client" ? supabase.from("verifier_org_rules").select("id,kind,config,severity,enabled,created_at").eq("org_id", r.scope.orgId).order("created_at") : supabase.from("verifier_rules").select("id,kind,config,severity,enabled,created_at").eq("user_id", userId).order("created_at"),
      getEntitlement(supabase, userId),
    ]);
    return { scope: r.scope.kind, canEdit: r.scope.kind === "personal" || ["owner", "admin"].includes(r.role ?? ""), version: book.version, overrides: book.overrides, builtins: BUILTIN_RULES, custom: custom ?? [], limit: CUSTOM_RULE_LIMITS[ent.plan] ?? 3, plan: ent.plan, aiMode: book.aiMode ?? "on_open" };
  });

export const setBuiltinRule = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { rule: string; enabled?: boolean; severity?: "warning" | "critical" }) => z.object({ rule: z.string().max(60), enabled: z.boolean().optional(), severity: z.enum(["warning", "critical"]).optional() }).parse(d))
  .handler(async ({ data, context }) => {
    const { enforceRateLimit } = await import("./rate-limit.server");
    await enforceRateLimit(context.userId, "write");
    const { validateOverride } = await import("./verify/rules");
    const clean = validateOverride(data.rule, { ...(data.enabled !== undefined ? { enabled: data.enabled } : {}), ...(data.severity ? { severity: data.severity } : {}) }); // throws for locked rules or lowering
    const { r } = await scopeFor(context, "edit");
    assertRulebookEditor(r);
    const vs = await import("./verify/verify.server");
    const cur = await vs.loadRulebook(context.supabase, context.userId, r.scope);
    const snap = await vs.bumpRulebook(context.userId, { ...cur.overrides, [data.rule]: { ...cur.overrides[data.rule], ...clean } }, undefined, r.scope);
    await vs.audit(context.userId, null, "rulebook", `rule_override:${data.rule}:v${snap.version}`);
    return { version: snap.version };
  });

export const saveCustomRule = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { id?: string; kind: string; config: unknown; severity: string; enabled?: boolean }) => z.object({ id: uuid.optional(), kind: z.string().max(40), config: z.unknown(), severity: z.string().max(10), enabled: z.boolean().optional() }).parse(d))
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;
    const { enforceRateLimit } = await import("./rate-limit.server");
    await enforceRateLimit(userId, "write");
    const { validateCustomRule, CUSTOM_RULE_LIMITS } = await import("./verify/rules");
    const clean = validateCustomRule(data.kind, data.config, data.severity);
    const { supabaseAdmin: db } = await import("@/integrations/supabase/client.server");
    const { r } = await scopeFor(context, "edit");
    assertRulebookEditor(r);
    if (r.scope.kind === "client") {
      const org = r.scope.orgId;
      if (data.id) {
        const { error } = await db.from("verifier_org_rules").update({ ...clean, config: clean.config as never, enabled: data.enabled ?? true }).eq("id", data.id).eq("org_id", org);
        if (error) throw new Error("Could not save the rule.");
      } else {
        const vs0 = await import("./verify/verify.server");
        await vs0.ensureOrgRulebook(org, userId); // copy the owner's rules first, so the limit counts them
        const { count } = await db.from("verifier_org_rules").select("id", { count: "exact", head: true }).eq("org_id", org);
        if ((count ?? 0) >= CUSTOM_RULE_LIMITS["Agency"]!) throw new Error(`The agency rulebook allows ${CUSTOM_RULE_LIMITS["Agency"]} custom rules.`);
        const { error } = await db.from("verifier_org_rules").insert({ org_id: org, created_by: userId, ...clean, config: clean.config as never, enabled: data.enabled ?? true });
        if (error) throw new Error("Could not save the rule.");
      }
      const vs = await import("./verify/verify.server");
      const snap = await vs.bumpRulebook(userId, undefined, undefined, r.scope);
      await vs.audit(userId, null, "rulebook", `org_custom_rule:${clean.kind}:v${snap.version}`);
      return { version: snap.version };
    }
    if (data.id) {
      const { data: own } = await supabase.from("verifier_rules").select("id").eq("id", data.id).eq("user_id", userId).maybeSingle();
      if (!own) throw new Error("Rule not found.");
      const { error } = await db.from("verifier_rules").update({ ...clean, config: clean.config as never, enabled: data.enabled ?? true }).eq("id", data.id).eq("user_id", userId);
      if (error) throw new Error("Could not save the rule.");
    } else {
      const { getEntitlement } = await import("./entitlements.server");
      const ent = await getEntitlement(supabase, userId);
      const limit = CUSTOM_RULE_LIMITS[ent.plan] ?? 3;
      const { count } = await db.from("verifier_rules").select("id", { count: "exact", head: true }).eq("user_id", userId);
      if ((count ?? 0) >= limit) throw new Error(`Your ${ent.plan} plan allows ${limit} custom rules.`);
      const { error } = await db.from("verifier_rules").insert({ user_id: userId, ...clean, config: clean.config as never, enabled: data.enabled ?? true });
      if (error) throw new Error("Could not save the rule.");
    }
    const vs = await import("./verify/verify.server");
    const snap = await vs.bumpRulebook(userId);
    await vs.audit(userId, null, "rulebook", `custom_rule:${clean.kind}:v${snap.version}`);
    return { version: snap.version };
  });

export const deleteCustomRule = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { id: string }) => z.object({ id: uuid }).parse(d))
  .handler(async ({ data, context }) => {
    const { supabaseAdmin: db } = await import("@/integrations/supabase/client.server");
    const { r } = await scopeFor(context, "edit");
    assertRulebookEditor(r);
    const { error } = r.scope.kind === "client"
      ? await db.from("verifier_org_rules").delete().eq("id", data.id).eq("org_id", r.scope.orgId)
      : await db.from("verifier_rules").delete().eq("id", data.id).eq("user_id", context.userId);
    if (error) throw new Error("Could not delete the rule.");
    const vs = await import("./verify/verify.server");
    const snap = await vs.bumpRulebook(context.userId, undefined, undefined, r.scope);
    await vs.audit(context.userId, null, "rulebook", `custom_rule_deleted:v${snap.version}`);
    return { version: snap.version };
  });

// ---------------- Proof library ----------------
export const listProof = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { own } = await scopeFor(context);
    const { data, error } = await own(context.supabase.from("proof_items").select("id,kind,title,detail,metric,source_url,file_path,workspace_id,verified_at,created_at")).order("created_at", { ascending: false }).limit(500);
    if (error) throw new Error("Could not load your proof.");
    return (data ?? []) as Pick<import("@/integrations/supabase/types").Database["public"]["Tables"]["proof_items"]["Row"], "id" | "kind" | "title" | "detail" | "metric" | "source_url" | "file_path" | "workspace_id" | "verified_at" | "created_at">[];
  });

export const saveProof = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { kind: string; title: string; detail?: string | null; metric?: string | null; source_url?: string | null; file_path?: string | null; workspace_id?: string | null }) => z.object({ kind: z.string().max(20), title: z.string().max(200), detail: z.string().max(600).nullish(), metric: z.string().max(100).nullish(), source_url: z.string().max(500).nullish(), file_path: z.string().max(300).nullish(), workspace_id: uuid.nullish() }).parse(d))
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;
    const { enforceRateLimit } = await import("./rate-limit.server");
    await enforceRateLimit(userId, "write");
    const { validateProof, PROOF_FILE_TYPES, PROOF_MAX_BYTES } = await import("./verify/rules");
    const clean = validateProof({ kind: data.kind, title: data.title, detail: data.detail ?? null, metric: data.metric ?? null, source_url: data.source_url ?? null });
    const { supabaseAdmin: db } = await import("@/integrations/supabase/client.server");
    let file_path: string | null = null;
    if (data.file_path) {
      // Only files in the caller's own folder, of an allowed type and size.
      const parts = data.file_path.split("/");
      if (parts.length !== 2 || parts[0] !== userId || !/^[\w.-]{1,120}$/.test(parts[1]!)) throw new Error("Invalid file.");
      const { data: list } = await db.storage.from("proof").list(userId, { search: parts[1]! });
      const obj = (list ?? []).find((o) => o.name === parts[1]);
      const meta = (obj?.metadata ?? {}) as { mimetype?: string; size?: number };
      if (!obj || !PROOF_FILE_TYPES.includes(meta.mimetype ?? "") || (meta.size ?? 0) > PROOF_MAX_BYTES) { if (obj) await db.storage.from("proof").remove([data.file_path]); throw new Error("Files must be PNG, JPEG, WebP or PDF, up to 10 MB."); }
      file_path = data.file_path;
    }
    const { r, cols } = await scopeFor(context, "create");
    if (data.workspace_id && r.scope.kind === "client") throw new Error("Client accounts don't use legacy client workspaces.");
    if (data.workspace_id) {
      const { data: ws } = await supabase.from("client_workspaces").select("id").eq("id", data.workspace_id).eq("user_id", userId).maybeSingle();
      if (!ws) throw new Error("Workspace not found.");
    }
    const { data: row, error } = await db.from("proof_items").insert({ ...cols(), ...clean, file_path, workspace_id: data.workspace_id ?? null, verified_at: clean.source_url || file_path ? new Date().toISOString() : null }).select("id").single();
    if (error || !row) throw new Error("Could not save the proof.");
    return { id: row.id as string };
  });

export const deleteProof = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { id: string }) => z.object({ id: uuid }).parse(d))
  .handler(async ({ data, context }) => {
    const { supabaseAdmin: db } = await import("@/integrations/supabase/client.server");
    const { r, own } = await scopeFor(context, "delete");
    const { data: p } = await own(context.supabase.from("proof_items").select("id,file_path").eq("id", data.id)).maybeSingle();
    if (!p) throw new Error("Proof not found in this account.");
    if (p.file_path) await db.storage.from("proof").remove([p.file_path]);
    const { applyScope } = await import("./rover-scope.server");
    await applyScope(db.from("proof_items").delete().eq("id", p.id), r.scope, context.userId);
    return { ok: true };
  });

export const proofFileUrl = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { id: string }) => z.object({ id: uuid }).parse(d))
  .handler(async ({ data, context }) => {
    const { r, own } = await scopeFor(context);
    const { data: p } = await own(context.supabase.from("proof_items").select("file_path").eq("id", data.id)).maybeSingle();
    if (!p?.file_path) throw new Error("No file attached.");
    const { SIGNED_URL_SECONDS } = await import("./verify/rules");
    // Personal: signed as the caller, so storage RLS still applies. Client: the file sits in its uploader's private
    // folder; staff who can read this client's proof row get a short-lived link signed by the server.
    const signer = r.scope.kind === "client" ? (await import("@/integrations/supabase/client.server")).supabaseAdmin : context.supabase;
    const { data: s, error } = await signer.storage.from("proof").createSignedUrl(p.file_path, SIGNED_URL_SECONDS);
    if (error || !s) throw new Error("Could not open the file.");
    return { url: s.signedUrl, expiresIn: SIGNED_URL_SECONDS };
  });
