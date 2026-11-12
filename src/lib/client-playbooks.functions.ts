import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { z } from "zod";

const orgScope = z.object({ orgId: z.string().uuid(), spaceId: z.string().uuid() });
const step = z.object({ agent_id: z.string().max(60), instruction: z.string().trim().min(1).max(500) });
const playbookInput = z.object({
  id: z.string().uuid().optional(), orgId: z.string().uuid(), spaceId: z.string().uuid().optional(),
  name: z.string().trim().min(1).max(60), description: z.string().max(300).default(""),
  icp: z.string().max(4000).default(""), offerAngle: z.string().max(2000).default(""), tone: z.string().max(500).default(""),
  bannedClaims: z.array(z.string().trim().min(1).max(300)).max(30).default([]),
  channelMix: z.array(z.string().trim().min(1).max(40)).max(10).default([]),
  steps: z.array(step).min(1).max(8),
});

export const getClientPlaybooks = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((i: unknown) => orgScope.parse(i)).handler(async ({ data, context }) => {
    const { resolveScope } = await import("./rover-scope.server");
    const r = await resolveScope(context, data, "read");
    const query = r.read.from("agent_playbooks").select("id,org_id,assigned_space_id,name,description,icp,offer_angle,tone,banned_claims,channel_mix,steps,version,archived")
      .eq("org_id", data.orgId).eq("archived", false).order("updated_at", { ascending: false });
    const { data: rows, error } = await (r.role === "member" ? query.eq("assigned_space_id", data.spaceId) : query);
    if (error) throw new Error("Client playbooks unavailable.");
    return rows ?? [];
  });

export const saveClientPlaybook = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((i: unknown) => playbookInput.parse(i)).handler(async ({ data, context }) => {
    const { orgGuard } = await import("./agency-clients.functions");
    await orgGuard(context, data.orgId, ["owner", "admin", "manager"]);
    const { enforceRateLimit } = await import("./rate-limit.server"); await enforceRateLimit(context.userId, "write", undefined, true);
    const { validatePlaybook, stepAgents } = await import("./agents/playbooks");
    const errors = validatePlaybook({ name: data.name, description: data.description, steps: data.steps }, stepAgents([]));
    if (errors.length) throw new Error(errors[0]);
    const { data: result, error } = await context.supabase.rpc("agency_playbook_command", { _action: "save", _data: data });
    if (error) throw new Error(error.message);
    return result;
  });

export const assignClientPlaybook = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((i: unknown) => orgScope.extend({ playbookId: z.string().uuid().nullable() }).parse(i)).handler(async ({ data, context }) => {
    const { orgGuard } = await import("./agency-clients.functions"); await orgGuard(context, data.orgId, ["owner", "admin", "manager"]);
    const { enforceRateLimit } = await import("./rate-limit.server"); await enforceRateLimit(context.userId, "write", undefined, true);
    const { data: result, error } = await context.supabase.rpc("agency_playbook_command", { _action: "assign", _data: data });
    if (error) throw new Error(error.message);
    return result;
  });
