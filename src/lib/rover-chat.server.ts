// @Rover inside workspace chat. Server-only.
// Reads use the summoner's RLS client; Rover's own posts and audit rows are service-role writes.
// Every action goes through the existing Teams guardrails (enforceAction / decideAction).
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database, Json } from "@/integrations/supabase/types";
import {
  INTENT_ACTION, ROVER_FAILURE, canApproveRun, WORKSPACE_HARD_LOCKS, approvalBody, blockedExplanation, buildRoverPrompt,
  classifyRoverRequest, hasRoverMention, parseRoverOutput, roverRequestText, workspaceAutonomy, workspaceLevel,
  type RoverIntent, type RoverOutput,
} from "./agents/workspace-ladder";
import { fenceUntrusted, type Action } from "./agents/guardrails";

type Sb = SupabaseClient<Database>;
export type RoverCtx = { supabase: Sb; userId: string };
export class RoverRefusal extends Error {}

async function admin() { return (await import("@/integrations/supabase/client.server")).supabaseAdmin; }
const nowIso = () => new Date().toISOString();

async function postRover(orgId: string, channelId: string, rootId: string, body: string, usedKnowledge: string[] = []) {
  const db = await admin();
  const { data, error } = await db.from("messages").insert({ org_id: orgId, channel_id: channelId, author_id: null, author_kind: "agent", agent_id: "rover", parent_id: rootId, body: body.slice(0, 7900), used_knowledge: usedKnowledge }).select("id").single();
  if (error || !data) throw new Error("reply_unavailable");
  return data.id;
}

/** Body-free run audit on the existing Teams trace log. */
async function auditRun(userId: string, missionId: string | null, run: { orgId: string; channelId: string; messageId: string }, action: string, outcome: string, intent: string, tokens?: { in: number; out: number }) {
  const db = await admin();
  const ok = ["done", "waiting_approval", "approved"].includes(outcome);
  await db.from("agent_traces").insert({
    user_id: userId, mission_id: missionId, agent: "rover", tool: "workspace_run", action_type: action, guard_decision: outcome,
    decision: ok ? "allowed" : "blocked", rule: `workspace:${intent}`, result: outcome === "failed" ? "failed" : ok ? "ok" : "blocked",
    started_at: nowIso(), org_id: run.orgId, channel_id: run.channelId, message_id: run.messageId,
    tokens_in: tokens?.in ?? null, tokens_out: tokens?.out ?? null,
  });
}

function docBody(text: string) {
  const paragraphs = text.split(/\n{2,}/).map(p => p.trim()).filter(Boolean).slice(0, 200);
  return { type: "doc", content: paragraphs.map(p => ({ type: "paragraph", content: [{ type: "text", text: p.slice(0, 20000) }] })) };
}

async function taskTarget(sb: Sb, orgId: string, channelSpaceId: string | null) {
  let spaceId = channelSpaceId;
  if (!spaceId) {
    const { data } = await sb.from("spaces").select("id,kind,created_at").eq("org_id", orgId).order("created_at").limit(50);
    spaceId = (data?.find(s => s.kind === "team") ?? data?.[0])?.id ?? null;
  }
  if (!spaceId) throw new RoverRefusal("There's no space to put a task in yet.");
  const [lists, statuses] = await Promise.all([
    sb.from("task_lists").select("id").eq("space_id", spaceId).is("archived_at", null).order("position").limit(1),
    sb.from("task_statuses").select("id,category").eq("space_id", spaceId).order("position"),
  ]);
  const listId = lists.data?.[0]?.id; const statusId = (statuses.data?.find(s => s.category === "todo") ?? statuses.data?.[0])?.id;
  if (!listId || !statusId) throw new RoverRefusal("That space has no active task list.");
  return { spaceId, listId, statusId };
}

export async function summonRover(ctx: RoverCtx, messageId: string) {
  const { supabase: sb, userId } = ctx;
  const { data: msg } = await sb.from("messages").select("id,org_id,channel_id,parent_id,author_id,author_kind,body,deleted_at").eq("id", messageId).maybeSingle();
  if (!msg || msg.deleted_at) throw new RoverRefusal("Message unavailable.");
  // Loop safety: only a human's own message can summon; Rover's messages never trigger Rover.
  if (msg.author_kind !== "user" || msg.author_id !== userId) throw new RoverRefusal("Only the author of a message can ask Rover from it.");
  if (!hasRoverMention(msg.body)) throw new RoverRefusal("Mention @Rover to ask for help.");
  const { data: role } = await sb.rpc("workspace_role", { _org: msg.org_id });
  if (!role || role === "guest") throw new RoverRefusal("Guests can't ask Rover yet.");
  const { data: channel } = await sb.from("channels").select("id,org_id,space_id,archived_at").eq("id", msg.channel_id).maybeSingle();
  if (!channel || channel.archived_at) throw new RoverRefusal("This channel is read-only.");

  const { enforceRateLimit } = await import("./rate-limit.server");
  await enforceRateLimit(userId, "rover_summon", "You've asked Rover 10 times this hour. Please try again later.", true);
  await enforceRateLimit(`org:${msg.org_id}`, "rover_summon_org", "This workspace has reached today's Rover limit.", true);

  const rootId = msg.parent_id ?? msg.id;
  const intent = classifyRoverRequest(msg.body);
  const action = INTENT_ACTION[intent] ?? intent;
  const db = await admin();
  await db.from("workspace_agent_runs").update({ status: "failed", outcome: "stale", finished_at: nowIso() }).eq("root_message_id", rootId).eq("status", "running").lt("created_at", new Date(Date.now() - 120000).toISOString());
  const { data: run, error } = await db.from("workspace_agent_runs").insert({ org_id: msg.org_id, channel_id: msg.channel_id, root_message_id: rootId, trigger_message_id: msg.id, summoner_id: userId, intent, action }).select("id").single();
  if (error || !run) {
    if (error?.code === "23505") throw new RoverRefusal(error.message.includes("trigger_message") ? "Rover already answered this message." : "Rover is already working on this thread.");
    throw new Error("run_unavailable");
  }
  const scope = { orgId: msg.org_id, spaceId: channel.space_id, channelId: msg.channel_id, messageId: msg.id };
  let missionId: string | null = null;
  try {
    const { ensureWorkspaceMission } = await import("./agents/guardrails.server");
    missionId = await ensureWorkspaceMission(userId);
    await db.from("workspace_agent_runs").update({ mission_id: missionId }).eq("id", run.id);
    return await execute({ sb, db, userId, runId: run.id, missionId, rootId, channelSpaceId: channel.space_id, request: roverRequestText(msg.body), intent, action, scope });
  } catch (e) {
    if (e instanceof RoverRefusal) {
      await db.from("workspace_agent_runs").update({ status: "blocked", outcome: "refused", finished_at: nowIso() }).eq("id", run.id);
      await auditRun(userId, missionId, scope, action, "blocked", intent).catch(() => {});
      throw e;
    }
    console.error("[rover] run failed", e instanceof Error ? e.name : "unknown");
    const reply = await postRover(msg.org_id, msg.channel_id, rootId, ROVER_FAILURE).catch(() => null);
    await db.from("workspace_agent_runs").update({ status: "failed", outcome: "failed", reply_message_id: reply, finished_at: nowIso() }).eq("id", run.id);
    await auditRun(userId, missionId, scope, action, "failed", intent).catch(() => {});
    return { state: "failed" as const, runId: run.id };
  }
}

type Exec = { sb: Sb; db: Awaited<ReturnType<typeof admin>>; userId: string; runId: string; missionId: string; rootId: string; channelSpaceId: string | null; request: string; intent: RoverIntent; action: string; scope: { orgId: string; spaceId: string | null; channelId: string; messageId: string } };

async function execute(x: Exec) {
  const { GuardrailStop, enforceAction, agentSettings, auditAction } = await import("./agents/guardrails.server");
  const { sb, db, userId, runId, missionId, rootId, intent, scope } = x;
  const finish = (patch: Database["public"]["Tables"]["workspace_agent_runs"]["Update"]) => db.from("workspace_agent_runs").update({ ...patch, finished_at: nowIso() }).eq("id", runId);
  const guard = { autonomy: workspaceAutonomy, audit: scope };

  // Kill switch, budget and Never: reply once per thread with a short explanation.
  async function blocked(state: string, rule: string) {
    const text = blockedExplanation(state, rule);
    const { data: prev } = await db.from("workspace_agent_runs").select("id").eq("root_message_id", rootId).eq("status", "blocked").eq("outcome", state).neq("id", runId).gte("created_at", new Date(Date.now() - 86400000).toISOString()).limit(1);
    const reply = prev?.length ? null : await postRover(scope.orgId, scope.channelId, rootId, text);
    await finish({ status: "blocked", outcome: state, reply_message_id: reply });
    await auditRun(userId, missionId, scope, x.action, "blocked", intent);
    return { state: "blocked" as const, runId, notice: text, posted: Boolean(reply) };
  }

  if (WORKSPACE_HARD_LOCKS.includes(intent)) {
    if (intent === "delete") {
      try { await enforceAction(userId, missionId, "rover", "delete_data", guard); } catch (e) { if (!(e instanceof GuardrailStop)) throw e; }
    } else {
      await auditAction(userId, missionId, "rover", intent, "blocked_by_lock", `workspace_${intent}_locked`, undefined, scope);
    }
    return blocked("blocked_by_lock", `workspace_${intent}_locked`);
  }
  const action = INTENT_ACTION[intent] as Action;
  const settings = await agentSettings(userId);
  if (settings.paused || settings.blocked) {
    await auditAction(userId, missionId, "rover", action, "blocked", "global_pause", undefined, scope);
    return blocked("paused", "global_pause");
  }
  if (workspaceLevel(intent, settings.autonomy) === "never") {
    try { await enforceAction(userId, missionId, "rover", action, guard); } catch (e) { if (e instanceof GuardrailStop) return blocked(e.state, e.rule); throw e; }
  }
  // The AI step itself (read + draft) is a "research" step with a reserved budget unit.
  try { await enforceAction(userId, missionId, "rover", "research", { ...guard, aiStep: true }); }
  catch (e) { if (e instanceof GuardrailStop) return blocked(e.state, e.rule); throw e; }

  const { loadPeople } = await import("./people.server");
  const people = await loadPeople(sb, scope.orgId, userId);
  const label = (id: string | null) => people.find(p => p.id === id)?.name ?? "Teammate";
  const { loadRoverContext } = await import("./rover-reads");
  const context = await loadRoverContext(sb, scope.channelId, rootId, label);
  const prompt = buildRoverPrompt({ intent, request: x.request, ...context });
  // Agency A1c: a client-space answer may use only this client's scoped prospect/pipeline rows. The model can
  // cite their stable IDs, but cannot mutate them; every requested action still follows the ladder below.
  const { loadClientRoverContext, usedClientCitations } = await import("./agency-rover.server");
  const clientContext = await loadClientRoverContext(sb, userId, scope.orgId, x.channelSpaceId, x.request).catch(() => null);
  const groundedSystem = clientContext?.prompt ? `${prompt.system}\n- Client prospect and pipeline rows are read-only data. Use their [prospect:…], [deal:…] and [activity:…] citations for claims about them.` : prompt.system;
  const groundedUser = clientContext?.prompt ? `${prompt.user}\n\nCURRENT CLIENT PROSPECTS AND PIPELINE (read-only):\n${fenceUntrusted(clientContext.prompt)}` : prompt.user;
  // Knowledge K3: workspace Rover uses ONLY the org's knowledge (org-wide + this channel's space), never anyone's
  // personal knowledge. Read with the summoner's RLS client, so role and space access decide what is visible.
  const { getKnowledgeContext, recordKnowledgeUse } = await import("./knowledge-context.server");
  const { ROVER_KNOWLEDGE_NOTE } = await import("./knowledge-context");
  const knowledge = await getKnowledgeContext({ db: sb, userId, workspaceId: null, mode: "org", org: { orgId: scope.orgId, spaceId: x.channelSpaceId }, task: "chat", query: x.request, budget: 2500 }).catch(() => null);
  const userPrompt = knowledge?.prompt ? `${groundedUser}\n\n${knowledge.prompt}\n${ROVER_KNOWLEDGE_NOTE}` : groundedUser;
  const { callAi, extractJson } = await import("./ai.server");
  const raw = await callAi({ system: groundedSystem, user: userPrompt, json: true });
  const out: RoverOutput = parseRoverOutput(extractJson(raw));
  const tokens = { in: Math.ceil((groundedSystem.length + userPrompt.length) / 4), out: Math.ceil(raw.length / 4) };
  await db.from("workspace_agent_runs").update({ ai_steps: 1, tokens_in: tokens.in, tokens_out: tokens.out }).eq("id", runId);
  const done = async (body: string, patch: Database["public"]["Tables"]["workspace_agent_runs"]["Update"] = {}, outcome = "done") => {
    const knowledgeUsed = knowledge?.ids ?? [];
    const clientUsed = usedClientCitations(body, clientContext?.ids ?? []);
    const reply = await postRover(scope.orgId, scope.channelId, rootId, body, [...knowledgeUsed, ...clientUsed]);
    await recordKnowledgeUse(userId, "chat_reply", reply, knowledgeUsed);
    await finish({ status: outcome === "waiting_approval" ? "waiting_approval" : "done", outcome, reply_message_id: reply, ...patch });
    await auditRun(userId, missionId, scope, action, outcome, intent, tokens);
    return { state: outcome as "done" | "waiting_approval", runId, replyId: reply };
  };

  // auto: answer / summarize / draft a reply for the human to send.
  if (intent === "answer" || intent === "summarize") return done(out.reply || "I don't have enough in this thread to answer that.");
  if (intent === "draft_reply") return done(`Here's a draft you can send yourself:\n\n${(out.draft?.body || out.reply || "").split("\n").map(l => `> ${l}`).join("\n")}`);

  // Ask actions (sending outside the workspace, contact reveal) — and any internal action the user set to Ask.
  async function stage(bodyText: string, intro: string) {
    const { data: task, error } = await db.from("agent_tasks").insert({ mission_id: missionId, user_id: userId, agent: "rover", instruction: `Workspace request: ${intent}`, status: "waiting_approval" }).select("id").single();
    if (error || !task) throw new Error("approval_unavailable");
    try { await enforceAction(userId, missionId, "rover", action, { ...guard, taskId: task.id, body: bodyText }); }
    catch (e) { if (!(e instanceof GuardrailStop)) throw e; if (e.state !== "waiting_approval") return blocked(e.state, e.rule); }
    const { data: approval } = await db.from("agent_action_approvals").select("id").eq("task_id", task.id).eq("action_type", action).eq("status", "pending").maybeSingle();
    if (!approval) throw new Error("approval_unavailable");
    const quoted = bodyText.split("\n").map(l => `> ${l}  `).join("\n");
    return done(`${intro}\n\n${quoted}\n\n**Needs approval.** Nothing has been sent or changed. The person who asked or a manager can approve or decline below.`, { agent_task_id: task.id, approval_id: approval.id }, "waiting_approval");
  }
  if (["send_email", "send_telegram", "external_post", "reveal_contact"].includes(intent)) {
    const body = intent === "reveal_contact" ? `Action: reveal contact\n\n${(out.reply || x.request).slice(0, 1000)}` : approvalBody(intent, out.draft ?? { to: "", subject: "", body: out.reply });
    return stage(body, out.reply && intent !== "reveal_contact" ? "I drafted this. It won't go anywhere without approval:" : "This needs approval first:");
  }

  // auto_notify: create a task (existing work_command, the summoner as created_by) or a draft doc.
  const level = workspaceLevel(intent, settings.autonomy);
  if (intent === "create_task") {
    const title = out.task?.title || x.request.slice(0, 120) || "Follow up";
    if (level === "ask") return stage(`Action: create task\nTitle: ${title}\n\n${out.task?.description ?? ""}`.trim(), "I can create this task once it's approved:");
    try { await enforceAction(userId, missionId, "rover", "task_create", guard); } catch (e) { if (e instanceof GuardrailStop) return blocked(e.state, e.rule); throw e; }
    const target = await taskTarget(sb, scope.orgId, x.channelSpaceId);
    const { data: created, error } = await sb.rpc("work_command", { _action: "message_to_task", _data: { orgId: scope.orgId, ...target, messageId: scope.messageId, title, description: out.task?.description ?? "" } as Json });
    const taskId = (created as { id?: string } | null)?.id;
    if (error || !taskId) throw new RoverRefusal(error?.message.includes("rate limit") ? "Task rate limit reached. Try again in a minute." : "I couldn't create that task with your permissions.");
    await db.from("task_activity").insert({ task_id: taskId, actor_id: userId, kind: "rover_created", to: { agent: "rover", run: runId } });
    return done(`${out.reply ? `${out.reply}\n\n` : ""}Created a task: **${title.replace(/[*_`]/g, "")}**`, { result_task_id: taskId });
  }
  if (intent === "create_doc") {
    const title = out.doc?.title || "Draft from chat";
    if (level === "ask") return stage(`Action: create doc\nTitle: ${title}`, "I can start this draft doc once it's approved:");
    try { await enforceAction(userId, missionId, "rover", "draft_create", guard); } catch (e) { if (e instanceof GuardrailStop) return blocked(e.state, e.rule); throw e; }
    const target = await taskTarget(sb, scope.orgId, x.channelSpaceId);
    const { validateDocBody } = await import("./docs");
    const bodyJson = validateDocBody(docBody(out.doc?.body || out.reply || title), { orgId: scope.orgId, allowMentions: false });
    const { data: created, error } = await sb.rpc("doc_command", { _action: "create", _data: { orgId: scope.orgId, spaceId: target.spaceId, title: `Draft: ${title}`.slice(0, 200), bodyJson } as unknown as Json });
    const docId = (created as { id?: string } | null)?.id;
    if (error || !docId) throw new RoverRefusal("I couldn't create that doc with your permissions.");
    return done(`${out.reply ? `${out.reply}\n\n` : ""}Started a draft doc: **${title.replace(/[*_`]/g, "")}**`, { result_doc_id: docId });
  }
  return done(out.reply || "Done.");
}

export async function decideRoverApproval(ctx: RoverCtx, runId: string, decision: "approve" | "reject") {
  const { supabase: sb, userId } = ctx;
  const { data: run } = await sb.from("workspace_agent_runs").select("*").eq("id", runId).maybeSingle();
  if (!run) throw new RoverRefusal("Request unavailable.");
  if (run.status !== "waiting_approval" || !run.approval_id || !run.mission_id) throw new RoverRefusal("This request was already handled.");
  const { data: role } = await sb.rpc("workspace_role", { _org: run.org_id });
  if (!role || role === "guest") throw new RoverRefusal("Guests can't approve Rover requests.");
  if (!canApproveRun(run, userId, role)) throw new RoverRefusal("Only the person who asked or a manager can approve this.");
  const { enforceRateLimit } = await import("./rate-limit.server");
  await enforceRateLimit(userId, "write", undefined, true);
  const db = await admin();
  const { data: a } = await db.from("agent_action_approvals").select("*").eq("id", run.approval_id).maybeSingle();
  // Exact-version binding: the card shows version 1; an edited approval must be reviewed where it was edited.
  if (!a || a.user_id !== run.summoner_id || a.version !== 1 || !["pending", "approved"].includes(a.status)) throw new RoverRefusal("This approval changed. Review it in Team HQ.");
  const { auditAction, enforceAction, GuardrailStop } = await import("./agents/guardrails.server");
  const { data: runChannel } = await db.from("channels").select("space_id").eq("id", run.channel_id).maybeSingle();
  const scope = { orgId: run.org_id, spaceId: runChannel?.space_id ?? null, channelId: run.channel_id, messageId: run.trigger_message_id };
  const { loadPeople } = await import("./people.server");
  const name = (await loadPeople(sb, run.org_id, userId)).find(p => p.id === userId)?.name ?? "a teammate";
  const close = async (status: "approved" | "rejected" | "blocked", outcome: string, text: string) => {
    const reply = await postRover(run.org_id, run.channel_id, run.root_message_id, text);
    await db.from("workspace_agent_runs").update({ status, outcome, finished_at: nowIso() }).eq("id", run.id).eq("status", "waiting_approval");
    await auditRun(run.summoner_id, run.mission_id, scope, run.action, status, run.intent);
    return { state: status, replyId: reply };
  };
  if (decision === "reject") {
    const { data: changed } = await db.from("agent_action_approvals").update({ status: "rejected" }).eq("id", a.id).eq("version", a.version).in("status", ["pending", "approved"]).select("id");
    if (!changed?.length) throw new RoverRefusal("This approval changed.");
    await auditAction(run.summoner_id, run.mission_id, "user", run.action, "reject", `human_reject:version_${a.version}`, a.task_id ?? undefined, scope);
    return close("rejected", "rejected", `Declined by ${name}. Nothing was sent or changed.`);
  }
  if (a.status === "pending") {
    const { data: changed } = await db.from("agent_action_approvals").update({ status: "approved" }).eq("id", a.id).eq("version", a.version).eq("status", "pending").select("id");
    if (!changed?.length) throw new RoverRefusal("This approval changed.");
  }
  await auditAction(run.summoner_id, run.mission_id, "user", run.action, "approve", `human_approve:version_${a.version}`, a.task_id ?? undefined, scope);
  // Re-run the same guardrails with the exact approved body: pause, Never and hard locks still win.
  try { await enforceAction(run.summoner_id, run.mission_id, "rover", run.action as Action, { autonomy: workspaceAutonomy, audit: scope, ...(a.task_id ? { taskId: a.task_id } : {}), body: a.body }); }
  catch (e) { if (e instanceof GuardrailStop) return close("blocked", e.state, blockedExplanation(e.state, e.rule)); throw e; }
  await db.from("agent_action_approvals").update({ status: "consumed" }).eq("id", a.id).eq("status", "approved");
  // No outbound sender is connected to the workspace, so an approved send never leaves Rover.
  const text = run.intent === "reveal_contact"
    ? `Approved by ${name}. Contact reveals happen on the prospect page, where the lead credit is shown first — nothing was revealed here.`
    : ["send_email", "send_telegram", "external_post"].includes(run.intent)
      ? `Approved by ${name}. Sending from the workspace isn't connected, so nothing was sent — copy the draft above to send it yourself.`
      : `Approved by ${name}. Ask me again in this thread to carry it out.`;
  return close("approved", "approved_not_sent", text);
}
