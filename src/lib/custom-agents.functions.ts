import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { z } from "zod";
import {
  AGENT_COLORS, CLONABLE_BASES, CUSTOM_JOB_MAX, CUSTOM_NAME_MAX, CUSTOM_ROLE_MAX,
  customAgentLimit, slugify, validateCustomAgent,
} from "./agents/custom";
import { AGENT_POLICY, type Tool } from "./agents/policy";

const TOOLS = ["ai", "site_snapshot", "web_search", "business_db", "claim_check"] as const;
const schema = z.object({
  id: z.string().uuid().optional(),
  name: z.string().trim().min(1).max(CUSTOM_NAME_MAX),
  role: z.string().trim().min(1).max(CUSTOM_ROLE_MAX),
  job: z.string().trim().max(CUSTOM_JOB_MAX).optional(),
  base_agent: z.enum(CLONABLE_BASES as unknown as [string, ...string[]]),
  color: z.string().max(40),
  tools: z.array(z.enum(TOOLS)).max(5),
  enabled: z.boolean().optional(),
});

export const getCustomAgents = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth]).handler(async ({ context }) => {
  const [c, ent] = await Promise.all([
    context.supabase.from("custom_agents").select("*").eq("user_id", context.userId).order("created_at"),
    (await import("./entitlements.server")).getEntitlement(context.supabase, context.userId),
  ]);
  if (c.error) throw new Error("Could not load custom agents.");
  return { agents: c.data ?? [], limit: customAgentLimit(ent.plan), bases: CLONABLE_BASES, colors: AGENT_COLORS, basePolicies: Object.fromEntries(CLONABLE_BASES.map((b) => [b, { tools: AGENT_POLICY[b].tools, artifacts: AGENT_POLICY[b].artifacts }])) };
});

export const saveCustomAgent = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth]).inputValidator((d) => schema.parse(d)).handler(async ({ data, context }) => {
  const { enforceRateLimit } = await import("./rate-limit.server");
  await enforceRateLimit(context.userId, "write");
  const errors = validateCustomAgent({ name: data.name, role: data.role, job: data.job ?? "", base_agent: data.base_agent, tools: data.tools as Tool[], color: data.color });
  if (errors.length) throw new Error(errors[0]);
  const { supabaseAdmin: db } = await import("@/integrations/supabase/client.server");
  const row = { user_id: context.userId, name: data.name, role: data.role, job: data.job ?? "", base_agent: data.base_agent, color: data.color, tools: data.tools as never, enabled: data.enabled ?? true };
  if (data.id) {
    const { data: own } = await context.supabase.from("custom_agents").select("id").eq("id", data.id).eq("user_id", context.userId).maybeSingle();
    if (!own) throw new Error("Agent not found.");
    const { error } = await db.from("custom_agents").update(row).eq("id", data.id).eq("user_id", context.userId);
    if (error) throw new Error("Could not save agent.");
    return { id: data.id };
  }
  const { getEntitlement } = await import("./entitlements.server");
  const ent = await getEntitlement(context.supabase, context.userId);
  const { data: existing } = await context.supabase.from("custom_agents").select("id,slug").eq("user_id", context.userId);
  if ((existing ?? []).length >= customAgentLimit(ent.plan)) throw new Error(`Your plan allows ${customAgentLimit(ent.plan)} custom agents.`);
  let slug = slugify(data.name) || "agent";
  let n = 2;
  while ((existing ?? []).some((x) => x.slug === slug)) slug = `${slugify(data.name)}-${n++}`;
  const { data: created, error } = await db.from("custom_agents").insert({ ...row, slug }).select("id,slug").single();
  if (error) throw new Error("Could not save agent.");
  return created;
});

export const setCustomAgentEnabled = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth]).inputValidator((d) => z.object({ id: z.string().uuid(), enabled: z.boolean() }).parse(d)).handler(async ({ data, context }) => {
  const { enforceRateLimit } = await import("./rate-limit.server");
  await enforceRateLimit(context.userId, "write");
  const { data: own } = await context.supabase.from("custom_agents").select("id").eq("id", data.id).eq("user_id", context.userId).maybeSingle();
  if (!own) throw new Error("Agent not found.");
  const { supabaseAdmin: db } = await import("@/integrations/supabase/client.server");
  const { error } = await db.from("custom_agents").update({ enabled: data.enabled }).eq("id", data.id).eq("user_id", context.userId);
  if (error) throw new Error("Could not update agent.");
  return { ok: true };
});
