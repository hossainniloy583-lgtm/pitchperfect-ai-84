// Client-safe custom agent rules (Phase C). A custom agent inherits its base
// agent's policy exactly and can only narrow the tool allowlist — never widen.
import { normalizeTier } from "../plans";
import { AGENT_POLICY, type AgentPolicy, type Tool } from "./policy";
import type { AgentId } from "./registry";

export const CUSTOM_AGENT_LIMITS = { Free: 0, Starter: 1, Pro: 5, Agency: 15 } as const;
export function customAgentLimit(plan: string) { return CUSTOM_AGENT_LIMITS[normalizeTier(plan)]; }

/** Lead and Verifier can never be cloned. */
export const CLONABLE_BASES = ["researcher", "writer", "strategist", "manager", "scout"] as const;
export type ClonableBase = (typeof CLONABLE_BASES)[number];

export const CUSTOM_NAME_MAX = 40;
export const CUSTOM_ROLE_MAX = 80;
export const CUSTOM_JOB_MAX = 600;

/** Palette of existing agent color tokens a custom agent may use. */
export const AGENT_COLORS = [
  { id: "scout", value: "var(--agent-scout)" },
  { id: "researcher", value: "var(--agent-researcher)" },
  { id: "strategist", value: "var(--agent-strategist)" },
  { id: "writer", value: "var(--agent-writer)" },
  { id: "manager", value: "var(--agent-manager)" },
] as const;

export type CustomAgentLike = {
  slug: string;
  base_agent: ClonableBase;
  name: string;
  role: string;
  job?: string;
  color?: string;
  tools: Tool[];
  enabled: boolean;
};

export function isCustomAgentId(id: string) { return id.startsWith("custom:"); }
export function customAgentId(slug: string) { return `custom:${slug}`; }
export function customSlug(id: string) { return id.replace(/^custom:/, ""); }

export function slugify(name: string): string {
  return name.toLowerCase().trim().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40);
}

/** Effective policy for a custom agent: base policy with tools intersected. */
export function customPolicy(agent: Pick<CustomAgentLike, "base_agent" | "tools">): AgentPolicy {
  const base = AGENT_POLICY[agent.base_agent as AgentId];
  return { ...base, tools: base.tools.filter((t) => agent.tools.includes(t)) };
}

export function validateCustomAgent(input: { name: string; role: string; job?: string; base_agent: string; tools: Tool[]; color?: string }): string[] {
  const errors: string[] = [];
  const name = input.name.trim();
  if (!name) errors.push("Name is required.");
  if (name.length > CUSTOM_NAME_MAX) errors.push(`Name must be ${CUSTOM_NAME_MAX} characters or fewer.`);
  if (!input.role.trim()) errors.push("Role line is required.");
  if (input.role.length > CUSTOM_ROLE_MAX) errors.push(`Role line must be ${CUSTOM_ROLE_MAX} characters or fewer.`);
  if ((input.job ?? "").length > CUSTOM_JOB_MAX) errors.push(`Job description must be ${CUSTOM_JOB_MAX} characters or fewer.`);
  if (!(CLONABLE_BASES as readonly string[]).includes(input.base_agent)) errors.push("Base type must be one of the specialist agents. Rover Lead and the Verifier cannot be cloned.");
  const base = (CLONABLE_BASES as readonly string[]).includes(input.base_agent) ? AGENT_POLICY[input.base_agent as AgentId] : null;
  if (base) {
    const widened = input.tools.filter((t) => !base.tools.includes(t));
    if (widened.length) errors.push(`A custom agent can only narrow its base agent's tools (not add: ${widened.join(", ")}).`);
  }
  if (input.color && !AGENT_COLORS.some((c) => c.value === input.color)) errors.push("Choose a color from the agent palette.");
  return errors;
}

/** Mention lookup across built-in and custom agents. */
export function customByMention(handle: string, customs: CustomAgentLike[]): CustomAgentLike | null {
  const h = handle.toLowerCase().replace(/^custom:/, "");
  return customs.find((c) => c.slug === h || c.name.toLowerCase().replace(/\s+/g, "") === h.replace(/\s+/g, "")) ?? null;
}
