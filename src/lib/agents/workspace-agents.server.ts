// Cron-runner pickup for Rover Teams agents assigned to workspace tasks. Server-only.
// Reads are scoped to the assignment's own task after re-checking the assigner's space access;
// writes go through agent_task_command, which re-checks org/space/access and refuses done statuses.
import type { Json } from "@/integrations/supabase/types";
import { taskAgentAutonomy } from "./workspace-ladder";
import { buildTaskAgentPrompt, parseTaskAgentOutput, taskAgentBlockedText, TASK_AGENT_FAILURE, type AssignableAgent, type TaskAgentContext } from "./task-agent";

async function admin() { return (await import("@/integrations/supabase/client.server")).supabaseAdmin; }
type Db = Awaited<ReturnType<typeof admin>>;
type Assignment = { id: string; task_id: string; org_id: string; space_id: string; agent_id: string; assigned_by: string; runs: number };

export async function loadAgentTaskContext(db: Db, a: Assignment): Promise<TaskAgentContext> {
  const { data: allowed, error } = await db.rpc("work_person_access", { _org: a.org_id, _space: a.space_id, _user: a.assigned_by, _allow_guest: false });
  if (error || !allowed) throw new Error("assigner_access");
  const { data: task } = await db.from("tasks").select("id,title,description,status_id,archived_at").eq("id", a.task_id).eq("org_id", a.org_id).eq("space_id", a.space_id).maybeSingle();
  if (!task || task.archived_at) throw new Error("task_unavailable");
  const [checklist, comments, statuses] = await Promise.all([
    db.from("task_checklist_items").select("id,text,done").eq("task_id", task.id).order("position").limit(100),
    db.from("task_comments").select("body,agent_id,created_at").eq("task_id", task.id).is("deleted_at", null).order("created_at", { ascending: false }).limit(20),
    db.from("task_statuses").select("id,name,category").eq("space_id", a.space_id).eq("org_id", a.org_id).order("position"),
  ]);
  return { task: { id: task.id, title: task.title, description: task.description, status_id: task.status_id }, checklist: checklist.data ?? [], comments: comments.data ?? [], statuses: statuses.data ?? [] };
}

async function command(db: Db, assignment: string, action: "comment" | "checklist" | "status", data: Record<string, unknown>) {
  const { data: result, error } = await db.rpc("agent_task_command", { _assignment: assignment, _action: action, _data: data as Json });
  if (error) throw new Error(`agent_command_${action}`);
  return result;
}

export async function runAssignment(db: Db, a: Assignment) {
  const { GuardrailStop, enforceAction, ensureWorkspaceMission } = await import("./guardrails.server");
  const agent = a.agent_id as AssignableAgent;
  const missionId = await ensureWorkspaceMission(a.assigned_by);
  await db.from("task_agent_assignees").update({ mission_id: missionId }).eq("id", a.id);
  const guard = { autonomy: taskAgentAutonomy, audit: { orgId: a.org_id, spaceId: a.space_id, workTaskId: a.task_id } };
  const ctx = await loadAgentTaskContext(db, a);
  await enforceAction(a.assigned_by, missionId, agent, "research", { ...guard, aiStep: true });
  const { callAi, extractJson } = await import("../ai.server");
  const prompt = buildTaskAgentPrompt(agent, ctx);
  // Knowledge K3: org-wide + this task's space only — never the assigner's personal knowledge. The service read is
  // org/space-filtered and only runs after work_person_access confirmed the assigner is a non-guest with space access
  // (the same condition the org knowledge RLS policies apply).
  const { getKnowledgeContext } = await import("../knowledge-context.server");
  const { ROVER_KNOWLEDGE_NOTE } = await import("../knowledge-context");
  const knowledge = await getKnowledgeContext({ userId: a.assigned_by, workspaceId: null, mode: "org", org: { orgId: a.org_id, spaceId: a.space_id }, task: "agent", query: `${ctx.task.title} ${ctx.task.description ?? ""}`.slice(0, 600), budget: 2000 }).catch(() => null);
  const userPrompt = knowledge?.prompt ? `${prompt.user}\n\n${knowledge.prompt}\n${ROVER_KNOWLEDGE_NOTE}` : prompt.user;
  const plan = parseTaskAgentOutput(extractJson(await callAi({ system: prompt.system, user: userPrompt, json: true })), ctx);
  // Receipt: the comment carrying the result also carries the knowledge ids used (citation ids only, never text).
  const { usedKnowledgeIds } = await import("../knowledge-context");
  const used = usedKnowledgeIds(knowledge?.ids ?? []);
  const receipt = async (body: string) => {
    const r = await command(db, a.id, "comment", { body, usedKnowledge: used }) as { id?: string } | null;
    const { recordKnowledgeUse } = await import("../knowledge-context.server");
    await recordKnowledgeUse(a.assigned_by, "task_comment", r?.id ?? null, used);
  };
  if (plan.output) await command(db, a.id, "comment", { body: plan.progress });
  else await receipt(plan.progress);
  const notes: string[] = [];
  for (const itemId of plan.checklist) {
    try { await enforceAction(a.assigned_by, missionId, agent, "task_create", guard); await command(db, a.id, "checklist", { itemId }); }
    catch (e) { if (e instanceof GuardrailStop) { notes.push(taskAgentBlockedText(e.state)); break; } throw e; }
  }
  if (plan.output) await receipt(plan.output);
  if (plan.status && plan.status.category === "done") {
    // Always a human decision: stage an approval on the existing flow and wait.
    const { data: staged, error } = await db.from("agent_tasks").insert({ mission_id: missionId, user_id: a.assigned_by, agent, instruction: "Workspace task: move to done", status: "waiting_approval" }).select("id").single();
    if (error || !staged) throw new Error("approval_unavailable");
    const body = `Move task ${a.task_id} to status ${plan.status.id}`;
    try { await enforceAction(a.assigned_by, missionId, agent, "stage_change", { ...guard, taskId: staged.id, body }); }
    catch (e) {
      if (!(e instanceof GuardrailStop)) throw e;
      if (e.state === "waiting_approval") {
        const { data: approval } = await db.from("agent_action_approvals").select("id").eq("task_id", staged.id).eq("status", "pending").maybeSingle();
        await command(db, a.id, "comment", { body: `This looks ready to move to **${plan.status.name}**. That needs approval from the person who assigned me or a manager.` });
        await db.from("task_agent_assignees").update({ status: "waiting_approval", pending_status_id: plan.status.id, approval_id: approval?.id ?? null, agent_task_id: staged.id, claim_expires_at: null }).eq("id", a.id).eq("status", "running");
        return "waiting_approval";
      }
      notes.push(taskAgentBlockedText(e.state));
    }
  } else if (plan.status) {
    try { await enforceAction(a.assigned_by, missionId, agent, "task_create", guard); await command(db, a.id, "status", { statusId: plan.status.id }); }
    catch (e) { if (e instanceof GuardrailStop) notes.push(taskAgentBlockedText(e.state)); else throw e; }
  }
  if (notes.length) await command(db, a.id, "comment", { body: [...new Set(notes)].join("\n") });
  await db.from("task_agent_assignees").update({ status: "idle", claim_expires_at: null, error_code: null }).eq("id", a.id).eq("status", "running");
  return "idle";
}

/** Bounded batch; claims are atomic (queued → running) and expire, so a crash never double-runs or sticks. */
export async function runWorkspaceAgents(limit = 3) {
  const db = await admin();
  const { agentSettings, GuardrailStop } = await import("./guardrails.server");
  const now = new Date().toISOString();
  await db.from("task_agent_assignees").update({ status: "queued", claim_expires_at: null }).eq("status", "running").lt("claim_expires_at", now);
  const { data: queue } = await db.from("task_agent_assignees").select("id,task_id,org_id,space_id,agent_id,assigned_by,runs").eq("status", "queued").order("created_at").limit(20);
  let processed = 0;
  for (const a of queue ?? []) {
    if (processed >= limit) break;
    const settings = await agentSettings(a.assigned_by).catch(() => null);
    if (!settings || settings.paused || settings.blocked) continue; // kill switch: stays queued until resumed
    const { data: claimed } = await db.from("task_agent_assignees").update({ status: "running", claim_expires_at: new Date(Date.now() + 180000).toISOString(), runs: a.runs + 1, last_run_at: now }).eq("id", a.id).eq("status", "queued").select("id").maybeSingle();
    if (!claimed) continue;
    processed++;
    try { await runAssignment(db, a); }
    catch (e) {
      const state = e instanceof GuardrailStop ? e.state : "failed";
      console.error("[task-agent] run stopped", state);
      await command(db, a.id, "comment", { body: state === "failed" ? TASK_AGENT_FAILURE : taskAgentBlockedText(state) }).catch(() => {});
      await db.from("task_agent_assignees").update({ status: state === "paused" ? "queued" : "failed", error_code: state, claim_expires_at: null }).eq("id", a.id).eq("status", "running");
    }
  }
  return { processed };
}
