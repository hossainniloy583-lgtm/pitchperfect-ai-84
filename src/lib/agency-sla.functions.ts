import { z } from "zod";
import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

export const getAgencyServiceRisks = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth]).inputValidator((i: unknown) => z.object({ orgId: z.string().uuid() }).parse(i)).handler(async ({ data, context }) => {
  const { orgGuard } = await import("./agency-clients.functions");
  await orgGuard(context, data.orgId, ["owner", "admin", "manager", "member"]);
  const { data: risks, error } = await context.supabase.rpc("agency_sla_cards", { _org: data.orgId });
  if (error) throw new Error("Client service health is unavailable");
  return risks;
});

export const getClientServiceTargets = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth]).inputValidator((i: unknown) => z.object({ orgId: z.string().uuid(), spaceId: z.string().uuid() }).parse(i)).handler(async ({ data, context }) => {
  const { clientGuard } = await import("./agency-clients.functions");
  await clientGuard(context, data.orgId, data.spaceId, "read");
  const { data: target, error } = await context.supabase.from("client_service_targets").select("reply_within_hours,report_cadence,updated_at").eq("org_id", data.orgId).eq("space_id", data.spaceId).maybeSingle();
  if (error) throw new Error("Service targets are unavailable");
  return target;
});

export const saveClientServiceTargets = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth]).inputValidator((i: unknown) => z.object({ orgId: z.string().uuid(), spaceId: z.string().uuid(), replyWithinHours: z.number().int().min(1).max(720), reportCadence: z.enum(["week", "month"]) }).parse(i)).handler(async ({ data, context }) => {
  const { data: result, error } = await context.supabase.rpc("client_sla_command", { _action: "save", _data: data });
  if (error) throw new Error(error.message);
  return result;
});
