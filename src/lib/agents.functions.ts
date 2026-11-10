import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { isApprovalCurrent } from "@/lib/agents/claim";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

const uuid = z.string().uuid();

function friendly(err: unknown): never {
  const msg = err instanceof Error ? err.message : "Rover Team is unavailable right now.";
  throw new Error(msg);
}

type MissionCtx = { supabase: any; userId: string }; // eslint-disable-line @typescript-eslint/no-explicit-any
type Mission = { id: string; user_id: string; org_id: string | null; space_id: string | null; prospect_id: string | null; status: string; kind: string; goal: string; title: string; plan: { steps?: { agent: string; instruction: string }[]; billable?: string[]; agents?: string[] }; created_at: string };
/** A mission in the current account (caller RLS read). Client missions are shared by staff with access to that client. */
async function scopedMission(context: MissionCtx, id: string, action: "read" | "edit" = "read") {
  const { resolveScope, applyScope } = await import("./rover-scope.server");
  const r = await resolveScope(context, undefined, action);
  const { data } = await applyScope(r.read.from("agent_missions").select("*").eq("id", id), r.scope, context.userId).maybeSingle();
  if (!data) throw new Error("Mission not found.");
  return { m: data as Mission, r };
}
async function ownMission(context: MissionCtx, id: string, action: "read" | "edit" = "read") { return (await scopedMission(context, id, action)).m; }

export const listMissions = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { prospectId: string }) => z.object({ prospectId: uuid }).parse(d))
  .handler(async ({ data, context }) => {
    const { resolveScope, applyScope } = await import("./rover-scope.server");
    const r = await resolveScope(context, undefined, "read");
    const { data: rows } = await applyScope(context.supabase
      .from("agent_missions")
      .select("id,kind,title,goal,status,plan,created_at,updated_at")
      .eq("prospect_id", data.prospectId), r.scope, context.userId)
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
  .handler(async ({data,context}) => { const shared = await import("./channels/actions.server"); return shared.createMissionForUser(context,data); });

export const getMission = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { id: string }) => z.object({ id: uuid }).parse(d))
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;
    void userId;
    const mission = await ownMission(context, data.id);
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
    const { m, r } = await scopedMission(context, data.id, "edit");
    const { enforceRateLimit } = await import("./rate-limit.server");
    await enforceRateLimit(context.userId, "agent_tick");
    const { runTick } = await import("./agents/agents.server");
    try {
      // Mission work always runs as its creator (their guardrails and budget) inside its own account.
      return await runTick(m.user_id, data.id, r.scope);
    } catch (err) {
      friendly(err);
    }
  });

export const sendMissionMessage = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { id: string; text: string }) => z.object({ id: uuid, text: z.string().trim().min(1).max(2000) }).parse(d))
  .handler(async ({data,context}) => { const shared = await import("./channels/actions.server"); return shared.sendMissionMessageForUser(context,data); });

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
    const { m, r } = await scopedMission(context, data.id, "edit");
    const { scopedInsertValues } = await import("./rover-scope.server");
    const cols = scopedInsertValues(r.scope, context.userId);
    const { supabaseAdmin: db } = await import("@/integrations/supabase/client.server");
    const setStatus = (status: string) => db.from("agent_missions").update({ status }).eq("id", m.id);
    const log = (content: string) => db.from("agent_messages").insert({ ...cols, mission_id: m.id, agent: "lead", content });
    switch (data.action) {
      case "start":
        if (m.status === "awaiting_plan") { await setStatus("running"); await log("Starting the mission. I'll keep you posted."); }
        break;
      case "edit_plan":
        if (m.status !== "awaiting_plan" || !data.steps?.length) throw new Error("The plan can only be edited before the mission starts.");
        await db.from("agent_tasks").delete().eq("mission_id", m.id).eq("status", "queued");
        await db.from("agent_tasks").insert(data.steps.map((s, i) => ({ ...cols, mission_id: m.id, agent: s.agent, instruction: s.instruction, position: i + 1 })));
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
  .handler(async ({data,context}) => { const shared = await import("./channels/actions.server"); return shared.artifactActionForUser(context,data); });

/** Outputs waiting for the user's approval across all prospects (Work Desk inbox). */
export const listPendingDecisions = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { resolveScope, applyScope } = await import("./rover-scope.server");
    const r = await resolveScope(context, undefined, "read");
    const { data } = await applyScope(context.supabase.from("agent_artifacts")
      .select("id,title,kind,agent,created_at,mission_id,agent_missions!inner(prospect_id,title,prospects(business_name))"), r.scope, context.userId)
      .eq("status", "pending").order("created_at", { ascending: false }).limit(8);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    return (data ?? []).map((a: any) => ({ id: a.id, title: a.title, kind: a.kind, mission_id: a.mission_id, created_at: a.created_at, prospect_id: a.agent_missions?.prospect_id as string, prospect: a.agent_missions?.prospects?.business_name ?? "Prospect" }));
  });

/** Missions finished in the background since the user last looked. */
export const listCompletionNotices = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    // Completion notices are for the mission's creator, in the current account.
    const { resolveScope, applyScope } = await import("./rover-scope.server");
    const r = await resolveScope(context, undefined, "read");
    const { data } = await applyScope(context.supabase
      .from("agent_missions")
      .select("id,prospect_id,title"), r.scope, context.userId)
      .eq("user_id", context.userId)
      .eq("completion_unseen", true)
      .limit(5);
    if (data?.length) {
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      await supabaseAdmin.from("agent_missions").update({ completion_unseen: false }).in("id", data.map((m: { id: string }) => m.id)).eq("user_id", context.userId);
    }
    return data ?? [];
  });

export const getMissionTrace = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { id: string }) => z.object({ id: uuid }).parse(d))
  .handler(async ({ data, context }) => {
    // The mission is already in scope; its traces/tasks are read by mission id through RLS.
    const m = await ownMission(context, data.id);
    const [traces, tasks] = await Promise.all([
      context.supabase.from("agent_traces").select("id,task_id,agent,tool,decision,rule,attempt,started_at,duration_ms,tokens_in,tokens_out,result,error_code,source_count").eq("mission_id", m.id).order("started_at").limit(500),
      context.supabase.from("agent_tasks").select("id,agent,status,position,attempts,last_error_code,instruction").eq("mission_id", m.id).order("position"),
    ]);
    return { traces: traces.data ?? [], tasks: tasks.data ?? [] };
  });
