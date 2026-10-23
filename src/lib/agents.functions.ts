import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { isApprovalCurrent } from "@/lib/agents/claim";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

const uuid = z.string().uuid();

function friendly(err: unknown): never {
  const msg = err instanceof Error ? err.message : "Rover Team is unavailable right now.";
  throw new Error(msg);
}

async function ownMission(supabase: any, userId: string, id: string) {
  const { data } = await supabase.from("agent_missions").select("*").eq("id", id).eq("user_id", userId).maybeSingle();
  if (!data) throw new Error("Mission not found.");
  return data as { id: string; prospect_id: string | null; status: string; kind: string; goal: string; title: string; plan: { steps?: { agent: string; instruction: string }[]; billable?: string[]; agents?: string[] }; created_at: string };
}

export const listMissions = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { prospectId: string }) => z.object({ prospectId: uuid }).parse(d))
  .handler(async ({ data, context }) => {
    const { data: rows } = await context.supabase
      .from("agent_missions")
      .select("id,kind,title,goal,status,plan,created_at,updated_at")
      .eq("prospect_id", data.prospectId)
      .eq("user_id", context.userId)
      .order("created_at", { ascending: false })
      .limit(100);
    const ids = (rows ?? []).map((r) => r.id);
    const { data: arts } = ids.length
      ? await context.supabase.from("agent_artifacts").select("mission_id").in("mission_id", ids).neq("status", "superseded")
      : { data: [] as { mission_id: string }[] };
    const counts: Record<string, number> = {};
    for (const a of arts ?? []) counts[a.mission_id] = (counts[a.mission_id] ?? 0) + 1;
    return (rows ?? []).map((r) => ({ ...r, artifacts: counts[r.id] ?? 0 }));
  });

export const createMission = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { prospectId: string | null; goal: string; kind: "mission" | "chat"; playbookId?: string }) =>
    z.object({ prospectId: uuid.nullable(), goal: z.string().trim().min(2).max(1500), kind: z.enum(["mission", "chat"]), playbookId: uuid.optional() }).parse(d),
  )
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;
    const { enforceRateLimit } = await import("./rate-limit.server");
    await enforceRateLimit(userId, data.kind === "chat" ? "agent_chat" : "agent_mission");
    if (data.prospectId) {
      const { data: p } = await supabase.from("prospects").select("id").eq("id", data.prospectId).eq("user_id", userId).maybeSingle();
      if (!p) throw new Error("Prospect not found.");
    }
    if (data.kind === "mission") {
      const { getEntitlement } = await import("./entitlements.server");
      const { hasFeature } = await import("./plans");
      const ent = await getEntitlement(supabase, userId);
      if (!hasFeature(ent.plan, "full_report")) throw new Error("Rover Team missions are available on Starter and above. Ask Rover is free on every plan.");
    }
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    if (data.playbookId) {
      const { data: pb } = await supabase.from("agent_playbooks").select("id").eq("id", data.playbookId).eq("user_id", userId).eq("archived", false).maybeSingle();
      if (!pb) throw new Error("Playbook not found.");
    }
    const { data: m, error } = await supabaseAdmin
      .from("agent_missions")
      .insert({ user_id: userId, prospect_id: data.prospectId, kind: data.kind, goal: data.goal, title: data.goal.slice(0, 80), status: data.kind === "chat" ? "chat" : "planning", playbook_id: data.playbookId ?? null })
      .select("id")
      .single();
    if (error || !m) throw new Error("Could not start this mission.");
    const agents = await import("./agents/agents.server");
    try {
      if (data.kind === "chat") await agents.handleUserMessage(userId, m.id, data.goal);
      else {
        await supabaseAdmin.from("agent_messages").insert({ user_id: userId, mission_id: m.id, agent: "user", content: data.goal });
        await agents.planMission(userId, m.id, data.prospectId, data.goal);
      }
    } catch (err) {
      const {recordAIBlock}=await import("./agents/ai-block.server");await recordAIBlock(userId,err);
      const msg = err instanceof Error ? err.message : "Planning failed.";
      await supabaseAdmin.from("agent_messages").insert({ user_id: userId, mission_id: m.id, agent: "lead", content: `I couldn't plan this yet: ${msg}`, meta: { kind: "error" } });
      const state=(err as {state?:string})?.state;
      if (data.kind === "mission") await supabaseAdmin.from("agent_missions").update({ status: state === "over_budget" ? "budget_reached" : state === "paused" ? "paused" : "failed" }).eq("id", m.id);
    }
    return { id: m.id };
  });

export const getMission = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { id: string }) => z.object({ id: uuid }).parse(d))
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;
    const mission = await ownMission(supabase, userId, data.id);
    const [tasks, messages, artifacts, sources, usage] = await Promise.all([
      supabase.from("agent_tasks").select("id,agent,instruction,status,position,error").eq("mission_id", data.id).order("position"),
      supabase.from("agent_messages").select("id,agent,content,meta,created_at").eq("mission_id", data.id).order("created_at"),
      supabase.from("agent_artifacts").select("*").eq("mission_id", data.id).neq("status", "superseded").order("created_at"),
      supabase.from("agent_sources").select("*").eq("mission_id", data.id).order("created_at"),
      supabase.from("agent_usage_events").select("kind,quantity").eq("mission_id", data.id),
    ]);
    const totals: Record<string, number> = {};
    for (const u of usage.data ?? []) totals[u.kind] = (totals[u.kind] ?? 0) + u.quantity;
    return {
      mission,
      tasks: tasks.data ?? [],
      messages: messages.data ?? [],
      artifacts: artifacts.data ?? [],
      sources: sources.data ?? [],
      usage: totals,
    };
  });

export const tickMission = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { id: string }) => z.object({ id: uuid }).parse(d))
  .handler(async ({ data, context }) => {
    await ownMission(context.supabase, context.userId, data.id);
    const { enforceRateLimit } = await import("./rate-limit.server");
    await enforceRateLimit(context.userId, "agent_tick");
    const { runTick } = await import("./agents/agents.server");
    try {
      return await runTick(context.userId, data.id);
    } catch (err) {
      friendly(err);
    }
  });

export const sendMissionMessage = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { id: string; text: string }) => z.object({ id: uuid, text: z.string().trim().min(1).max(2000) }).parse(d))
  .handler(async ({ data, context }) => {
    await ownMission(context.supabase, context.userId, data.id);
    const { enforceRateLimit } = await import("./rate-limit.server");
    await enforceRateLimit(context.userId, "agent_chat");
    const { handleUserMessage } = await import("./agents/agents.server");
    try {
      await handleUserMessage(context.userId, data.id, data.text);
    } catch (err) {
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      const {recordAIBlock}=await import("./agents/ai-block.server");await recordAIBlock(context.userId,err);
      await supabaseAdmin.from("agent_messages").insert({ user_id: context.userId, mission_id: data.id, agent: "lead", content: `I couldn't respond: ${err instanceof Error ? err.message : "the AI service is unavailable."}`, meta: { kind: "error" } });
    }
    return { ok: true };
  });

export const controlMission = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { id: string; action: string; taskId?: string; steps?: { agent: string; instruction: string }[] }) =>
    z
      .object({
        id: uuid,
        action: z.enum(["start", "pause", "resume", "stop", "retry", "skip", "edit_plan"]),
        taskId: uuid.optional(),
        steps: z.array(z.object({ agent: z.enum(["scout", "researcher", "strategist", "writer", "manager", "verifier"]), instruction: z.string().trim().min(2).max(1500) })).max(10).optional(),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    const { enforceRateLimit } = await import("./rate-limit.server");
    await enforceRateLimit(context.userId, "write");
    const m = await ownMission(context.supabase, context.userId, data.id);
    const { supabaseAdmin: db } = await import("@/integrations/supabase/client.server");
    const setStatus = (status: string) => db.from("agent_missions").update({ status }).eq("id", m.id);
    const log = (content: string) => db.from("agent_messages").insert({ user_id: context.userId, mission_id: m.id, agent: "lead", content });
    switch (data.action) {
      case "start":
        if (m.status === "awaiting_plan") { await setStatus("running"); await log("Starting the mission. I'll keep you posted."); }
        break;
      case "edit_plan":
        if (m.status !== "awaiting_plan" || !data.steps?.length) throw new Error("The plan can only be edited before the mission starts.");
        await db.from("agent_tasks").delete().eq("mission_id", m.id).eq("status", "queued");
        await db.from("agent_tasks").insert(data.steps.map((s, i) => ({ user_id: context.userId, mission_id: m.id, agent: s.agent, instruction: s.instruction, position: i + 1 })));
        await db.from("agent_missions").update({ plan: { steps: data.steps, agents: [...new Set(["lead", ...data.steps.map((s) => s.agent)])] } as never }).eq("id", m.id);
        break;
      case "pause":
        if (m.status === "running") { await setStatus("paused"); await log("Paused. Finished work is kept; queued steps wait until you resume. You can change instructions now."); }
        break;
      case "resume":
        if (["paused", "needs_input", "budget_reached"].includes(m.status)) { await setStatus("running"); await log("Resuming the mission."); }
        break;
      case "stop":
        await db.from("agent_tasks").update({ status: "cancelled" }).eq("mission_id", m.id).in("status", ["queued", "waiting"]);
        await setStatus("stopped");
        await log("Mission stopped. All completed outputs are still available.");
        break;
      case "retry":
      case "skip":
        if (!data.taskId) throw new Error("Missing step.");
        await db.from("agent_tasks").update({ status: data.action === "retry" ? "queued" : "cancelled", error: null, attempts: 0, last_error_code: null }).eq("id", data.taskId).eq("mission_id", m.id).eq("status", "failed");
        await setStatus("running");
        await log(data.action === "retry" ? "Retrying that step." : "Skipping that step and continuing without it.");
        break;
    }
    return { ok: true };
  });

export const artifactAction = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { id: string; action: string; version?: number; body?: string; note?: string }) =>
    z.object({ id: uuid, action: z.enum(["approve", "reject", "revise", "reveal", "mark_sent", "edit"]), version: z.number().int().optional(), body: z.string().max(8000).optional(), note: z.string().max(1000).optional() }).parse(d),
  )
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;
    const { enforceRateLimit } = await import("./rate-limit.server");
    await enforceRateLimit(userId, data.action === "reveal" ? "lead_reveal" : "write");
    const { data: art } = await supabase.from("agent_artifacts").select("*").eq("id", data.id).eq("user_id", userId).maybeSingle();
    if (!art) throw new Error("Output not found.");
    const m = await ownMission(supabase, userId, art.mission_id);
    const { supabaseAdmin: db } = await import("@/integrations/supabase/client.server");
    const d = (art.data ?? {}) as { channel?: string | null; contact?: Record<string, string | null> | null };
    const lead = (content: string) => db.from("agent_messages").insert({ user_id: userId, mission_id: m.id, agent: "lead", content });

    if (data.action === "edit") {
      if (!data.body?.trim()) throw new Error("Draft cannot be empty.");
      // Learning: store the before/after so the authoring agent can learn the user's style.
      const { recordDraftEdit } = await import("./agents/learning.server");
      await recordDraftEdit(userId, m.id, art.agent, art.id, art.body, data.body.trim(), m.prospect_id);
      // Any edit bumps the version, so an approval made against older content is rejected.
      await db.from("agent_artifacts").update({ body: data.body.trim(), approval_version: art.approval_version + 1, ...(art.status === "approved" ? { status: "pending" } : {}) }).eq("id", art.id);
      if (art.verdict === "REVISION REQUIRED") {
        // A blocked draft stays blocked until the Verifier re-checks the edited text.
        const { data: last } = await db.from("agent_tasks").select("position").eq("mission_id", m.id).order("position", { ascending: false }).limit(1);
        await db.from("agent_tasks").insert({ user_id: userId, mission_id: m.id, agent: "verifier", instruction: `User edited "${art.title}". Re-check it.`, position: (last?.[0]?.position ?? 0) + 1 });
        await db.from("agent_missions").update({ status: "running" }).eq("id", m.id);
        await lead(`You edited "${art.title}". Asking the Verifier to re-check it before it can be approved.`);
      }
      return { ok: true };
    }
    if (data.action === "reject") {
      await db.from("agent_artifacts").update({ status: "rejected" }).eq("id", art.id).eq("status", "pending");
      // Learning: a rejection reason feeds the authoring agent's notebook.
      if (data.note?.trim()) {
        const { learnFromRejection } = await import("./agents/learning.server");
        await learnFromRejection(userId, m.id, art.agent, data.note, art.id, m.prospect_id);
      }
      return { ok: true };
    }
    if (data.action === "revise") {
      const { data: last } = await db.from("agent_tasks").select("position").eq("mission_id", m.id).order("position", { ascending: false }).limit(1);
      const pos = (last?.[0]?.position ?? 0) + 1;
      await db.from("agent_tasks").insert([
        { user_id: userId, mission_id: m.id, agent: art.agent, instruction: `User asked to revise "${art.title}". ${data.note ?? ""}`.trim(), position: pos },
        { user_id: userId, mission_id: m.id, agent: "verifier", instruction: "Re-check the revised output.", position: pos + 1 },
      ]);
      await db.from("agent_missions").update({ status: "running" }).eq("id", m.id);
      await lead(`Sending "${art.title}" back to the team for a revision.`);
      return { ok: true };
    }
    if (!m.prospect_id && ["mark_sent","reveal"].includes(data.action)) throw new Error("Open a prospect mission for this action.");
    if (["approve","mark_sent","reveal"].includes(data.action)) {
      if (!isApprovalCurrent(art.approval_version,data.version)) throw new Error("Review the latest output version first.");
      const { prospectOptedOut }=await import("./agents/guardrails.server");
      if (["outreach","follow_up"].includes(art.kind) && await prospectOptedOut(userId,m.prospect_id)) throw new Error("This prospect is opted out or do-not-contact.");
    }
    if (data.action === "mark_sent") {
      const { canApprove: gateSend } = await import("./agents/policy");
      if (!gateSend(art.verdict).allowed) throw new Error(gateSend(art.verdict).rule);
      if (!m.prospect_id) throw new Error("Prospect required.");
      await supabase.from("prospect_activities").insert({ user_id: userId, prospect_id: m.prospect_id, kind: "sent", channel: d.channel ?? "email", detail: `Sent: ${art.title}` });
      const { data: p } = await supabase.from("prospects").select("status").eq("id", m.prospect_id).maybeSingle();
      if (p && ["New", "Reviewed", "Ready to Contact"].includes(p.status)) await supabase.from("prospects").update({ status: "Contacted" }).eq("id", m.prospect_id);
      await db.from("agent_artifacts").update({ status: "sent" }).eq("id", art.id);
      return { ok: true };
    }
    if (data.action === "reveal") {
      if (art.kind !== "contact" || !m.prospect_id) throw new Error("Only prospect contacts can be revealed.");
      const prospectId=m.prospect_id;
      const { chargeOnce, UsageError } = await import("./usage.server");
      try {
      return await chargeOnce(userId, "lead_reveal", `agent_reveal:${art.id}`, art.id, async () => {
      const { data: p } = await supabase.from("prospects").select("business_name,website").eq("id", prospectId).maybeSingle();
      const name = (d.contact?.["name"] ?? "").split(" ");
      const { webRevealLead } = await import("./leads.server");
      const found = await webRevealLead({ company_name: p?.business_name ?? null, company_website: p?.website ?? null, company_domain: null, first_name: name[0] ?? null, last_name: name.slice(1).join(" ") || null }).catch(() => null);
      const email = found?.email ?? null;
      if (!email) {
        await lead("No publicly listed email could be found for this contact, so no contact credit was used.");
        return { charge: false, value: { ok: true, found: false } };
      }
      const generic = /^(info|hello|contact|admin|office|enquiries|support|sales|team)@/i.test(email);
      await db.from("agent_artifacts").update({ data: { ...d, contact: { ...(d.contact ?? {}), email, email_type: generic ? "generic" : "probable" } } as never }).eq("id", art.id);
      await db.from("agent_usage_events").insert({ user_id: userId, mission_id: m.id, agent: "scout", kind: "contact_credit" });
      await lead(`Found a publicly listed ${generic ? "generic company" : "business"} email. 1 contact credit used.${generic ? " This is a shared inbox, not a verified direct contact." : " It's listed publicly but not independently verified."}`);
      return { charge: true, value: { ok: true, found: true } };
      });
      } catch (e) {
        if (e instanceof UsageError) throw new Error(e.code === "over_limit" ? "You've used all contact credits for this period." : e.code === "already_charged" ? "This contact was already looked up." : "This contact lookup is already in progress.");
        throw e;
      }
    }

    // approve — conditional update makes double clicks idempotent
    const { canApprove } = await import("./agents/policy");
    const gate = canApprove(art.verdict);
    if (!gate.allowed) throw new Error(gate.rule);
    if (!isApprovalCurrent(art.approval_version, data.version)) throw new Error("This draft changed since you opened it. Review the latest version, then approve.");
    const { data: claimed } = await db.from("agent_artifacts").update({ status: "approved" }).eq("id", art.id).eq("status", "pending").eq("approval_version", art.approval_version).select("id");
    if (!claimed?.length) return { ok: true };
    if (!m.prospect_id) return { ok: true };
    const body = art.body.slice(0, 3900);
    if (art.kind === "outreach" || art.kind === "follow_up") {
      const { getEntitlement } = await import("./entitlements.server");
      const { channelAllowed } = await import("./plans");
      const ent = await getEntitlement(supabase, userId);
      const channel = art.kind === "follow_up" ? "follow_up" : d.channel || "email";
      if (!channelAllowed(ent.plan, channel)) throw new Error("This channel needs the Starter plan. The draft stays in Mission Outputs.");
      await supabase.from("outreach_messages").upsert({ user_id: userId, prospect_id: m.prospect_id, channel, content: art.body, tone: null }, { onConflict: "prospect_id,channel" });
    } else {
      const label = art.kind === "contact" ? "Contact" : art.kind === "opportunity" ? "Opportunity analysis" : "Research";
      const contact = d.contact ? `\n${Object.entries(d.contact).filter(([, v]) => v).map(([k, v]) => `${k}: ${v}`).join("\n")}` : "";
      await supabase.from("prospect_notes").insert({ user_id: userId, prospect_id: m.prospect_id, content: `[Rover Team · ${label}] ${art.title}${contact}\n\n${body}`.slice(0, 4000) });
      if (art.kind === "opportunity") {
        const score = Number(/Score:\s*(\d{1,3})/i.exec(art.body)?.[1]);
        if (Number.isFinite(score) && score >= 0 && score <= 100) {
          await supabase.from("prospects").update({ opportunity_score: score, priority: score >= 80 ? "High" : score >= 60 ? "Medium" : "Low" }).eq("id", m.prospect_id);
        }
      }
    }
    await supabase.from("prospect_activities").insert({ user_id: userId, prospect_id: m.prospect_id, kind: "note", detail: `Approved Rover Team output: ${art.title}` });
    return { ok: true };
  });

/** Outputs waiting for the user's approval across all prospects (Work Desk inbox). */
export const listPendingDecisions = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { data } = await context.supabase.from("agent_artifacts")
      .select("id,title,kind,agent,created_at,mission_id,agent_missions!inner(prospect_id,title,prospects(business_name))")
      .eq("user_id", context.userId).eq("status", "pending").order("created_at", { ascending: false }).limit(8);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    return (data ?? []).map((a: any) => ({ id: a.id, title: a.title, kind: a.kind, mission_id: a.mission_id, created_at: a.created_at, prospect_id: a.agent_missions?.prospect_id as string, prospect: a.agent_missions?.prospects?.business_name ?? "Prospect" }));
  });

/** Missions finished in the background since the user last looked. */
export const listCompletionNotices = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { data } = await context.supabase
      .from("agent_missions")
      .select("id,prospect_id,title")
      .eq("user_id", context.userId)
      .eq("completion_unseen", true)
      .limit(5);
    if (data?.length) {
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      await supabaseAdmin.from("agent_missions").update({ completion_unseen: false }).in("id", data.map((m) => m.id)).eq("user_id", context.userId);
    }
    return data ?? [];
  });

export const getMissionTrace = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { id: string }) => z.object({ id: uuid }).parse(d))
  .handler(async ({ data, context }) => {
    const m = await ownMission(context.supabase, context.userId, data.id);
    const [traces, tasks] = await Promise.all([
      context.supabase.from("agent_traces").select("id,task_id,agent,tool,decision,rule,attempt,started_at,duration_ms,tokens_in,tokens_out,result,error_code,source_count").eq("mission_id", m.id).eq("user_id", context.userId).order("started_at").limit(500),
      context.supabase.from("agent_tasks").select("id,agent,status,position,attempts,last_error_code,instruction").eq("mission_id", m.id).eq("user_id", context.userId).order("position"),
    ]);
    return { traces: traces.data ?? [], tasks: tasks.data ?? [] };
  });
