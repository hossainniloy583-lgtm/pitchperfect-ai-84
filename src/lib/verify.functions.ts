import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { SOURCE_KINDS, type CourtVerdict, type SourceKind } from "./verify/verify";

const uuid = z.string().uuid();

/** Docket: every verification + pending action approvals. Lazily checks unchecked pending outputs (rule-only, free). */
export const listDocket = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { supabase, userId } = context;
    const vs = await import("./verify/verify.server");
    const [arts, outs, acts, existing] = await Promise.all([
      supabase.from("agent_artifacts").select("id").eq("user_id", userId).eq("status", "pending").neq("agent", "verifier").limit(40),
      supabase.from("outreach_messages").select("id,prospect_id,channel").eq("user_id", userId).order("updated_at", { ascending: false }).limit(40),
      supabase.from("agent_action_approvals").select("id").eq("user_id", userId).eq("status", "pending").in("action_type", ["contact_reveal", "spend_credits", "stage_change"]).limit(40),
      supabase.from("verifications").select("source_id").eq("user_id", userId).limit(2000),
    ]);
    const have = new Set((existing.data ?? []).map((r) => r.source_id));
    // Lazy, rule-only backfill in small batches so the docket stays fast; the rest fill in on later loads.
    const todo: (() => Promise<unknown>)[] = [];
    for (const a of acts.data ?? []) if (!have.has(a.id)) todo.push(() => vs.loadSource(supabase, userId, "action_approval", a.id).then((s) => s && vs.verifyOutput({ userId, sourceKind: "action_approval", sourceId: a.id, prospectId: s.prospect_id, missionId: s.mission_id, body: s.body, kind: s.kind, title: s.title, author: "lead" })));
    for (const a of arts.data ?? []) if (!have.has(a.id)) todo.push(() => vs.verifyArtifact(userId, a.id));
    for (const o of outs.data ?? []) if (!have.has(o.id)) todo.push(() => vs.verifyOutreach(userId, o.prospect_id, o.channel));
    await Promise.race([Promise.allSettled(todo.slice(0, 6).map((f) => f())), new Promise((r) => setTimeout(r, 4000))]);

    const { data, error } = await supabase.from("verifications")
      .select("id,source_kind,source_id,prospect_id,mission_id,kind,title,verdict,status,rounds,author_agent,checked_at,decided_at,verification_findings(severity,resolved)")
      .eq("user_id", userId).neq("status", "superseded").order("checked_at", { ascending: false }).limit(200);
    if (error) { console.error("docket", error.message); throw new Error("Could not load the docket."); }
    const pids = [...new Set((data ?? []).map((v) => v.prospect_id).filter(Boolean))] as string[];
    const names = new Map((pids.length ? (await supabase.from("prospects").select("id,business_name").in("id", pids)).data ?? [] : []).map((p) => [p.id, p.business_name]));
    const today = new Date(); today.setUTCHours(0, 0, 0, 0);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const rows = (data ?? []).map((v: any) => {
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
    const { data: v } = await supabase.from("verifications").select("*").eq("id", data.id).eq("user_id", userId).maybeSingle();
    if (!v) throw new Error("Case not found.");
    const vs = await import("./verify/verify.server");
    const src = await vs.loadSource(supabase, userId, v.source_kind as SourceKind, v.source_id);
    const { data: findings } = await supabase.from("verification_findings").select("id,sentence_index,sentence,rule,severity,reason,suggestion,evidence_ids,origin,resolved,overrule_reason,resolved_at").eq("verification_id", v.id).eq("user_id", userId).order("created_at");
    let evidence: import("./evidence").EvidenceItem[] = [];
    if (v.prospect_id) {
      const { data: an } = await supabase.from("analyses").select("analysis_json").eq("prospect_id", v.prospect_id).eq("user_id", userId).order("created_at", { ascending: false }).limit(1).maybeSingle();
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
    return { verification: v, findings: findings ?? [], evidence, body: src?.body ?? "", sourceVersion: src?.version ?? 0, stale: !!src && currentHash !== v.body_hash, gate, action, prospect: src?.prospect ?? null };
  });

/** Every court decision: approve, reject, send back, overrule, edit, recheck. */
export const courtDecide = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { id: string; action: string; note?: string; findingId?: string; body?: string; ai?: boolean }) => z.object({
    id: uuid, action: z.enum(["approve", "reject", "send_back", "overrule", "edit", "recheck"]), note: z.string().max(1000).optional(), findingId: uuid.optional(), body: z.string().min(1).max(8000).optional(), ai: z.boolean().optional(),
  }).parse(d))
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;
    const { enforceRateLimit } = await import("./rate-limit.server");
    await enforceRateLimit(userId, "write");
    const { data: v } = await supabase.from("verifications").select("*").eq("id", data.id).eq("user_id", userId).maybeSingle();
    if (!v) throw new Error("Case not found.");
    if (!SOURCE_KINDS.includes(v.source_kind as SourceKind)) throw new Error("Unknown source.");
    const kind = v.source_kind as SourceKind;
    const vs = await import("./verify/verify.server");
    const pure = await import("./verify/verify");
    const { supabaseAdmin: db } = await import("@/integrations/supabase/client.server");
    const src = await vs.loadSource(supabase, userId, kind, v.source_id);
    if (!src) throw new Error("The source was removed.");
    const isArtifact = !["outreach_message", "action_approval"].includes(kind);
    const recheck = async (ai = false) => isArtifact ? vs.verifyArtifact(userId, v.source_id, ai) : kind === "outreach_message" ? vs.verifyOutreach(userId, src.prospect_id!, src.kind) : null;

    if (data.action === "overrule") {
      if (!data.findingId) throw new Error("Pick a finding.");
      const { data: f } = await supabase.from("verification_findings").select("id,severity,resolved").eq("id", data.findingId).eq("verification_id", v.id).eq("user_id", userId).maybeSingle();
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
        const { error } = await db.from("outreach_messages").update({ content: data.body!.slice(0, 8000) }).eq("id", v.source_id).eq("user_id", userId);
        if (error) throw new Error("Could not save the draft.");
      }
      const r = await recheck();
      await vs.audit(userId, v.mission_id, "recheck", `edit_recheck:${kind}`);
      return { ok: true, id: r?.id ?? v.id };
    }
    if (data.action === "recheck") {
      const r = await recheck(!!data.ai);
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
        await db.from("agent_messages").insert({ user_id: userId, mission_id: v.mission_id!, agent: "lead", content: `"${v.title}" has used ${pure.MAX_SEND_BACK_ROUNDS} revision rounds. Edit it yourself or reject it.` });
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
