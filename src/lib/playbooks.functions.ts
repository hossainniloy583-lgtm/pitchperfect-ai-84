import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { z } from "zod";
import {
  DESCRIPTION_MAX, NAME_MAX, PLAYBOOK_TEMPLATES, STEP_INSTRUCTION_MAX, canActivatePlaybook,
  playbookLimit, stepAgents, stepsFromPlan, validatePlaybook, type PlaybookStep,
} from "./agents/playbooks";
import type { CustomAgentLike } from "./agents/custom";
import type { Tool } from "./agents/policy";

const step = z.object({ agent_id: z.string().max(60), instruction: z.string().trim().min(1).max(STEP_INSTRUCTION_MAX) });
const schema = z.object({
  id: z.string().uuid().optional(),
  name: z.string().trim().min(1).max(NAME_MAX),
  description: z.string().trim().max(DESCRIPTION_MAX).optional(),
  steps: z.array(step).min(1).max(8),
  applies_to: z.object({ stages: z.array(z.string().max(40)).max(10).optional(), industries: z.array(z.string().max(60)).max(10).optional(), services: z.array(z.string().max(60)).max(10).optional() }).optional(),
});

async function customsOf(supabase: { from: (t: string) => never }, userId: string): Promise<CustomAgentLike[]> {
  const { data } = await (supabase.from("custom_agents") as { select: (s: string) => { eq: (a: string, b: string) => Promise<{ data: { slug: string; base_agent: string; name: string; role: string; tools: unknown; enabled: boolean }[] | null }> } }).select("slug,base_agent,name,role,tools,enabled").eq("user_id", userId);
  return (data ?? []).map((c) => ({ slug: c.slug, base_agent: c.base_agent as CustomAgentLike["base_agent"], name: c.name, role: c.role, tools: (c.tools as Tool[]) ?? [], enabled: c.enabled }));
}

export const getPlaybooks = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth]).handler(async ({ context }) => {
  const [p, v, ent] = await Promise.all([
    context.supabase.from("agent_playbooks").select("*").eq("user_id", context.userId).order("created_at"),
    context.supabase.from("playbook_versions").select("*").eq("user_id", context.userId).order("created_at", { ascending: false }).limit(200),
    (await import("./entitlements.server")).getEntitlement(context.supabase, context.userId),
  ]);
  if (p.error || v.error) throw new Error("Could not load playbooks.");
  return { playbooks: p.data ?? [], versions: v.data ?? [], templates: PLAYBOOK_TEMPLATES, limit: playbookLimit(ent.plan) };
});

export const savePlaybook = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth]).inputValidator((d) => schema.parse(d)).handler(async ({ data, context }) => {
  const { enforceRateLimit } = await import("./rate-limit.server");
  await enforceRateLimit(context.userId, "write");
  const customs = await customsOf(context.supabase as never, context.userId);
  const errors = validatePlaybook({ name: data.name, description: data.description ?? "", steps: data.steps, applies_to: data.applies_to as { stages?: string[]; industries?: string[]; services?: string[] } | undefined }, stepAgents(customs));
  if (errors.length) throw new Error(errors[0]);
  const { supabaseAdmin: db } = await import("@/integrations/supabase/client.server");
  const row = { user_id: context.userId, name: data.name, description: data.description ?? "", steps: data.steps as never, applies_to: (data.applies_to ?? {}) as never, updated_at: new Date().toISOString() };
  if (data.id) {
    const { data: own } = await context.supabase.from("agent_playbooks").select("*").eq("id", data.id).eq("user_id", context.userId).maybeSingle();
    if (!own) throw new Error("Playbook not found.");
    // Snapshot the current version before replacing it, so the user can roll back.
    await db.from("playbook_versions").upsert({ user_id: context.userId, playbook_id: own.id, version: own.version, name: own.name, description: own.description, steps: own.steps, applies_to: own.applies_to }, { onConflict: "playbook_id,version" });
    const { error } = await db.from("agent_playbooks").update({ ...row, version: own.version + 1 }).eq("id", own.id).eq("user_id", context.userId);
    if (error) throw new Error("Could not save playbook. Names must be unique.");
    return { id: own.id };
  }
  const { getEntitlement } = await import("./entitlements.server");
  const ent = await getEntitlement(context.supabase, context.userId);
  const { data: active } = await context.supabase.from("agent_playbooks").select("id").eq("user_id", context.userId).eq("archived", false);
  if (!canActivatePlaybook(ent.plan, (active ?? []).length)) throw new Error(`Your plan allows ${playbookLimit(ent.plan)} active playbooks.`);
  const { data: created, error } = await db.from("agent_playbooks").insert(row).select("id").single();
  if (error) throw new Error("Could not save playbook. Names must be unique.");
  return { id: created.id };
});

export const savePlaybookFromMission = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth]).inputValidator((d) => z.object({ mission_id: z.string().uuid(), name: z.string().trim().min(1).max(NAME_MAX), description: z.string().trim().max(DESCRIPTION_MAX).optional() }).parse(d)).handler(async ({ data, context }) => {
  const { enforceRateLimit } = await import("./rate-limit.server");
  await enforceRateLimit(context.userId, "write");
  // Playbooks are the user's own reusable method. The mission is read inside the current account (Personal or a
  // client the caller can open); only its plan steps come back, as a draft the user reviews before saving.
  const { resolveScope, applyScope } = await import("./rover-scope.server");
  const r = await resolveScope(context, undefined, "read");
  const { data: mission } = await applyScope(r.read.from("agent_missions").select("id,title,plan,status,user_id").eq("id", data.mission_id), r.scope, context.userId).maybeSingle();
  if (!mission) throw new Error("Mission not found in this account.");
  // In a client account only missions you started become your playbooks: a colleague's plan is theirs to reuse.
  if (mission.user_id !== context.userId) throw new Error("Only missions you started can become your playbooks.");
  if (mission.status !== "completed") throw new Error("Only completed missions can become playbooks.");
  const steps = stepsFromPlan(mission.plan as { steps?: { agent: string; instruction: string }[] });
  if (!steps.length) throw new Error("This mission's plan has no reusable steps.");
  return { name: data.name, description: data.description ?? "", steps, source_mission_id: mission.id };
});

export const restorePlaybookVersion = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth]).inputValidator((d) => z.object({ playbook_id: z.string().uuid(), version: z.number().int().min(1) }).parse(d)).handler(async ({ data, context }) => {
  const { enforceRateLimit } = await import("./rate-limit.server");
  await enforceRateLimit(context.userId, "write");
  const { data: own } = await context.supabase.from("agent_playbooks").select("*").eq("id", data.playbook_id).eq("user_id", context.userId).maybeSingle();
  if (!own) throw new Error("Playbook not found.");
  const { data: v } = await context.supabase.from("playbook_versions").select("*").eq("playbook_id", data.playbook_id).eq("version", data.version).maybeSingle();
  if (!v) throw new Error("Version not found.");
  const { supabaseAdmin: db } = await import("@/integrations/supabase/client.server");
  await db.from("playbook_versions").upsert({ user_id: context.userId, playbook_id: own.id, version: own.version, name: own.name, description: own.description, steps: own.steps, applies_to: own.applies_to }, { onConflict: "playbook_id,version" });
  const { error } = await db.from("agent_playbooks").update({ name: v.name, description: v.description, steps: v.steps, applies_to: v.applies_to, version: own.version + 1, updated_at: new Date().toISOString() }).eq("id", own.id).eq("user_id", context.userId);
  if (error) throw new Error("Could not restore that version.");
  return { ok: true };
});

export const archivePlaybook = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth]).inputValidator((d) => z.object({ id: z.string().uuid(), archived: z.boolean() }).parse(d)).handler(async ({ data, context }) => {
  const { enforceRateLimit } = await import("./rate-limit.server");
  await enforceRateLimit(context.userId, "write");
  const { data: own } = await context.supabase.from("agent_playbooks").select("id").eq("id", data.id).eq("user_id", context.userId).maybeSingle();
  if (!own) throw new Error("Playbook not found.");
  const { supabaseAdmin: db } = await import("@/integrations/supabase/client.server");
  const { error } = await db.from("agent_playbooks").update({ archived: data.archived, updated_at: new Date().toISOString() }).eq("id", data.id).eq("user_id", context.userId);
  if (error) throw new Error("Could not update playbook.");
  return { ok: true };
});

/** Server-side: bump usage stats when a playbook drives a mission. */
export async function recordPlaybookUse(userId: string, playbookId: string) {
  const { supabaseAdmin: db } = await import("@/integrations/supabase/client.server");
  const { data } = await db.from("agent_playbooks").select("used_count").eq("id", playbookId).eq("user_id", userId).maybeSingle();
  if (data) await db.from("agent_playbooks").update({ used_count: data.used_count + 1, last_used_at: new Date().toISOString() }).eq("id", playbookId);
}

/** Server-side runtime re-validation: load and check a playbook's steps. */
export async function loadPlaybookSteps(userId: string, playbookId: string): Promise<{ name: string; steps: PlaybookStep[] }> {
  const { supabaseAdmin: db } = await import("@/integrations/supabase/client.server");
  const { data: pb } = await db.from("agent_playbooks").select("*").eq("id", playbookId).eq("user_id", userId).maybeSingle();
  if (!pb || pb.archived) throw new Error("Playbook not found.");
  const { data: customs } = await db.from("custom_agents").select("slug,base_agent,name,role,tools,enabled").eq("user_id", userId);
  const list = (customs ?? []).map((c) => ({ slug: c.slug, base_agent: c.base_agent as CustomAgentLike["base_agent"], name: c.name, role: c.role, tools: (c.tools as Tool[]) ?? [], enabled: c.enabled }));
  const steps = pb.steps as PlaybookStep[];
  const errors = validatePlaybook({ name: pb.name, description: pb.description, steps }, stepAgents(list));
  if (errors.length) throw new Error(`Playbook step refused: ${errors[0]}`);
  return { name: pb.name, steps };
}
