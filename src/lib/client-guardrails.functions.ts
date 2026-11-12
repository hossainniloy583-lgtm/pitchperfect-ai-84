import { z } from "zod";
import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { ACTIONS, LEVELS } from "./agents/guardrails";

const scope = z.object({ orgId: z.string().uuid(), spaceId: z.string().uuid() });
const saveInput = scope.extend({
  autonomy: z.record(z.enum(ACTIONS), z.enum(LEVELS)),
  dailySendCap: z.number().int().min(0).max(10000).nullable(),
  dailyCreditBudget: z.number().int().min(0).max(100000).nullable(),
  killSwitch: z.boolean(),
});

export const getClientGuardrails = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth]).inputValidator((i: unknown) => scope.parse(i)).handler(async ({ data, context }) => {
  const { clientGuard } = await import("./agency-clients.functions");
  await clientGuard(context, data.orgId, data.spaceId, "read");
  const [settings, audit] = await Promise.all([
    context.supabase.from("client_guardrails").select("autonomy,daily_send_cap,daily_credit_budget,kill_switch,updated_by,updated_at").eq("org_id", data.orgId).eq("space_id", data.spaceId).maybeSingle(),
    context.supabase.from("client_guardrail_audit").select("id,actor_id,changed_fields,created_at").eq("org_id", data.orgId).eq("space_id", data.spaceId).order("created_at", { ascending: false }).limit(30),
  ]);
  if (settings.error || audit.error) throw new Error("Client guardrails are unavailable");
  return { settings: settings.data, audit: audit.data ?? [] };
});

export const saveClientGuardrails = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth]).inputValidator((i: unknown) => saveInput.parse(i)).handler(async ({ data, context }) => {
  const { data: result, error } = await context.supabase.rpc("client_guardrail_command", { _action: "save", _data: data });
  if (error) throw new Error(error.message);
  return result;
});
