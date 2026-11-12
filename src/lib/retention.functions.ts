import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { validateRetention } from "./retention";

const org = z.object({ orgId: z.string().uuid() });
export const getOrgRetention = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth]).inputValidator(org).handler(async ({ data, context }) => {
  const { data: settings, error } = await context.supabase.rpc("org_retention_command", { _action: "status", _data: data });
  if (error) throw new Error(error.message);
  return settings as { auditDays: number; syncLogDays: number; notificationDays: number; reportLinkDays: number };
});

export const saveOrgRetention = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth]).inputValidator(org.extend({ auditDays: z.number().int(), syncLogDays: z.number().int(), notificationDays: z.number().int(), reportLinkDays: z.number().int() })).handler(async ({ data, context }) => {
  validateRetention(data);
  const { data: result, error } = await context.supabase.rpc("org_retention_command", { _action: "save", _data: data });
  if (error) throw new Error(error.message);
  return result;
});
