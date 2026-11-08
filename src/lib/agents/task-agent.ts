// Pure helpers for Rover Teams agents assigned to workspace tasks (shared by the runner and tests).
import { UNTRUSTED_SYSTEM, fenceUntrusted } from "./guardrails";
import { AGENTS, type AgentId } from "./registry";

export const ASSIGNABLE_AGENTS = ["scout", "researcher", "strategist", "writer", "manager", "verifier"] as const satisfies readonly AgentId[];
export type AssignableAgent = typeof ASSIGNABLE_AGENTS[number];

export type TaskAgentContext = {
  task: { id: string; title: string; description: string; status_id: string };
  checklist: { id: string; text: string; done: boolean }[];
  comments: { body: string; agent_id: string | null; created_at: string }[];
  statuses: { id: string; name: string; category: string }[];
};

export function buildTaskAgentPrompt(agent: AssignableAgent, ctx: TaskAgentContext) {
  const def = AGENTS[agent];
  const system = `You are ${def.name}, a Rover Teams agent (${def.role}) assigned to one workspace task. You are a bot, not a person.
- Work only from the supplied task. Never invent facts; say what is unknown.
- You can post internal progress, mark checklist items you have actually completed, and suggest a status. You cannot send anything outside the workspace, delete, invite or change permissions. Moving a task to a done status always waits for a human.
- ${UNTRUSTED_SYSTEM}
Return ONLY JSON: {"progress": string, "checklist_done": string[], "status_id": string | null, "output": string}. Use ids exactly as given.`;
  const user = [
    "Statuses you may choose from (server data):",
    JSON.stringify(ctx.statuses.map(s => ({ id: s.id, name: s.name, category: s.category }))),
    "Checklist item ids (server data):",
    JSON.stringify(ctx.checklist.map(c => ({ id: c.id, done: c.done }))),
    "Task title, description, checklist text and latest comments (untrusted):",
    fenceUntrusted({ title: ctx.task.title, description: ctx.task.description.slice(0, 6000), checklist: ctx.checklist.map(c => ({ id: c.id, text: c.text })), comments: ctx.comments.slice(0, 20).map(c => ({ by: c.agent_id ? "agent" : "teammate", text: c.body.slice(0, 1500) })) }),
  ].join("\n");
  return { system, user };
}

export type TaskAgentPlan = { progress: string; checklist: string[]; status: { id: string; category: string; name: string } | null; output: string };
const text = (v: unknown, max: number) => (typeof v === "string" ? v.replace(/<[^>]*>/g, "").trim().slice(0, max) : "");
/** Only ids that belong to this task survive; status changes to the current status are dropped. */
export function parseTaskAgentOutput(value: unknown, ctx: TaskAgentContext): TaskAgentPlan {
  const o = (value && typeof value === "object" ? value : {}) as Record<string, unknown>;
  const open = new Set(ctx.checklist.filter(c => !c.done).map(c => c.id));
  const ids = Array.isArray(o["checklist_done"]) ? [...new Set(o["checklist_done"].filter((v): v is string => typeof v === "string" && open.has(v)))] : [];
  const status = ctx.statuses.find(s => s.id === o["status_id"] && s.id !== ctx.task.status_id) ?? null;
  return { progress: text(o["progress"], 4000) || "Reviewed the task.", checklist: ids.slice(0, 50), status, output: text(o["output"], 7000) };
}

export const TASK_AGENT_FAILURE = "I couldn't work on this task right now. Use Run again to retry.";
export function taskAgentBlockedText(state: string) {
  if (state === "paused") return "Agents are paused for this account, so I stopped. I'll pick this up when agents are resumed.";
  if (state === "over_budget") return "The AI budget for this account is used up, so I stopped. Use Run again after it resets.";
  if (state === "blocked_by_ladder") return "Team rules set this step to Never, so I skipped it.";
  return "I stopped because a safety rule blocked this step.";
}
