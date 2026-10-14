/** Client-safe agent policy (Phase 6). The orchestrator enforces this server-side. */
import type { AgentId } from "./registry";
import type { ClaimableTask } from "./claim";

export const ENFORCE_AGENT_POLICY = true;

export type Tool = "ai" | "site_snapshot" | "web_search" | "business_db" | "claim_check";

export type AgentPolicy = {
  tools: Tool[];
  artifacts: string[];
  maxAttempts: number;
  timeoutMs: number;
  /** Max AI calls this agent may make in one mission. */
  aiBudget: number;
  /** Read-only agents may run in parallel with each other. */
  readOnly: boolean;
  escalateTo: "lead" | "user";
  canApprove: false; // no agent ever approves; only the user does
};

const base = { maxAttempts: 3, timeoutMs: 120_000, aiBudget: 6, escalateTo: "lead" as const, canApprove: false as const };

export const AGENT_POLICY: Record<AgentId, AgentPolicy> = {
  lead: { ...base, tools: ["ai"], artifacts: [], readOnly: false, escalateTo: "user" },
  scout: { ...base, tools: ["ai", "web_search", "business_db"], artifacts: ["contact"], readOnly: true },
  researcher: { ...base, tools: ["ai", "web_search", "site_snapshot"], artifacts: ["research"], readOnly: true },
  strategist: { ...base, tools: ["ai"], artifacts: ["opportunity"], readOnly: false },
  writer: { ...base, tools: ["ai"], artifacts: ["outreach", "follow_up"], readOnly: false },
  manager: { ...base, tools: ["ai"], artifacts: ["follow_up", "proposal", "account_brief", "handoff"], readOnly: false },
  verifier: { ...base, tools: ["ai", "claim_check"], artifacts: [], readOnly: false, escalateTo: "user" },
};

export const MAX_PARALLEL = 2;

export type Decision = { allowed: boolean; rule: string };

export function checkTool(agent: AgentId, tool: Tool): Decision {
  const p = AGENT_POLICY[agent];
  if (!ENFORCE_AGENT_POLICY) return { allowed: true, rule: "policy_off" };
  return p?.tools.includes(tool) ? { allowed: true, rule: `${agent}.tools` } : { allowed: false, rule: `${agent} may not use ${tool}` };
}

export function checkArtifact(agent: AgentId, kind: string): Decision {
  const p = AGENT_POLICY[agent];
  if (!ENFORCE_AGENT_POLICY) return { allowed: true, rule: "policy_off" };
  return p?.artifacts.includes(kind) ? { allowed: true, rule: `${agent}.artifacts` } : { allowed: false, rule: `${agent} may not produce ${kind}` };
}

/** The Verifier can block: drafts needing revision are never approvable. */
export function canApprove(verdict: string | null | undefined): Decision {
  if (verdict === "REVISION REQUIRED") return { allowed: false, rule: "Verifier requires revision — edit or send back for revision first." };
  return { allowed: true, rule: "verifier_ok" };
}

export function attemptsExhausted(agent: AgentId, attempts: number) {
  return attempts >= (AGENT_POLICY[agent]?.maxAttempts ?? 3);
}

type RunTask = ClaimableTask & { agent: string };

/**
 * Tasks that may start now. Sequential by default; only consecutive read-only
 * tasks with met dependencies run together, capped at `limit`.
 */
export function pickRunnable<T extends RunTask>(tasks: T[], doneIds: Set<string>, nowIso: string, limit = MAX_PARALLEL): T[] {
  const sorted = [...tasks].sort((a, b) => a.position - b.position);
  const claimable = (t: T) => t.status === "queued" || (t.status === "running" && !!t.claim_expires_at && t.claim_expires_at < nowIso);
  const liveRunning = sorted.filter((t) => t.status === "running" && !claimable(t));
  const ro = (t: T) => AGENT_POLICY[t.agent as AgentId]?.readOnly === true;
  // A non-read-only task already in flight blocks everything else.
  if (liveRunning.some((t) => !ro(t))) return [];
  const slots = limit - liveRunning.length;
  if (slots <= 0) return [];
  const out: T[] = [];
  for (const t of sorted) {
    if (doneIds.has(t.id) || t.status === "failed" || (t.status === "running" && !claimable(t))) continue;
    if (!claimable(t)) continue;
    const depsMet = (t.depends_on ?? []).every((d) => doneIds.has(d));
    if (!depsMet) continue;
    if (!ro(t)) {
      if (out.length === 0 && liveRunning.length === 0) out.push(t);
      break;
    }
    out.push(t);
    if (out.length >= slots) break;
  }
  return out;
}

/** Retry transient failures until the agent's attempt cap; then escalate to the user. */
export function decideFailure(agent: AgentId, code: string, attempt: number): "retry" | "pause" | "escalate" {
  if (code === "credits" || code === "denied") return "pause";
  if (code === "budget" || code === "config" || code === "not_found") return "escalate";
  if (attemptsExhausted(agent, attempt)) return "escalate";
  return ["rate_limit", "timeout", "parse", "ai"].includes(code) ? "retry" : "escalate";
}
