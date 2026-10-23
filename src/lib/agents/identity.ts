// Client-safe agent identity resolution. Defaults live in registry.ts (edit there,
// or via a Lovable prompt). Per-account overrides come from agent_identity_overrides.
// Precedence: saved override -> config default -> initials. Stable IDs never change.
import { useSyncExternalStore } from "react";
import { AGENTS, type AgentId } from "./registry";

export type IdentityOverride = {
  agent_id: string;
  display_name: string | null;
  role_label: string | null;
  avatar_url: string | null;
  enabled: boolean;
};

export type ResolvedAgent = (typeof AGENTS)[AgentId] & {
  defaultName: string;
  avatarUrl: string | null;
  enabled: boolean;
  overridden: boolean;
  initials: string;
};

export type CustomAgentInfo = {
  slug: string;
  base_agent: string;
  name: string;
  role: string;
  color: string;
  avatar_path: string | null;
  enabled: boolean;
};

let overrides: Record<string, IdentityOverride> = {};
let customs: Record<string, CustomAgentInfo> = {};
let version = 0;
const listeners = new Set<() => void>();

export function setIdentityOverrides(list: IdentityOverride[]) {
  overrides = Object.fromEntries(list.map((o) => [o.agent_id, o]));
  version++;
  listeners.forEach((l) => l());
}

export function setCustomAgents(list: CustomAgentInfo[]) {
  customs = Object.fromEntries(list.map((c) => [`custom:${c.slug}`, c]));
  version++;
  listeners.forEach((l) => l());
}

export function resolveAgent(id: string, source: Record<string, IdentityOverride> = overrides): ResolvedAgent {
  const custom = customs[id];
  if (custom) {
    return {
      id: id as AgentId,
      name: custom.name,
      short: custom.name.split(/\s+/)[0] ?? custom.name,
      role: custom.role,
      color: custom.color,
      working: "Working",
      webSearch: false,
      defaultName: custom.name,
      avatarUrl: custom.avatar_path ? `${import.meta.env["VITE_SUPABASE_URL"]}/storage/v1/object/public/agent-avatars/${custom.avatar_path}` : null,
      enabled: custom.enabled,
      overridden: true,
      initials: custom.name.split(/\s+/).map((w) => w[0]).join("").slice(0, 2).toUpperCase(),
    };
  }
  const def = AGENTS[id as AgentId] ?? AGENTS.lead;
  const o = source[def.id];
  const name = o?.display_name?.trim() || def.name;
  return {
    ...def,
    name,
    role: o?.role_label?.trim() || def.role,
    defaultName: def.name,
    avatarUrl: o?.avatar_url ?? null,
    enabled: o ? o.enabled : true,
    overridden: !!o && (!!o.display_name || !!o.role_label || !!o.avatar_url || !o.enabled),
    initials: name.split(/\s+/).map((w) => w[0]).join("").slice(0, 2).toUpperCase(),
  };
}

/** Re-render when identities change. */
export function useAgentIdentities() {
  useSyncExternalStore(
    (l) => { listeners.add(l); return () => listeners.delete(l); },
    () => version,
    () => 0,
  );
  return resolveAgent;
}
