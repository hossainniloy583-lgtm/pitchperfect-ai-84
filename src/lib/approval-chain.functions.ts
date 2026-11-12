import { z } from "zod";
import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

const scope = z.object({ orgId: z.string().uuid(), spaceId: z.string().uuid() });

export const getClientApprovals = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth]).inputValidator((i: unknown) => scope.parse(i)).handler(async ({ data, context }) => {
  const { loadClientApprovals } = await import("./approval-chain.server");
  return loadClientApprovals(context.supabase, context.userId, data.orgId, data.spaceId);
});

export const saveClientApprovalSettings = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth]).inputValidator((i: unknown) => scope.extend({ managerReviewFor: z.array(z.enum(["outreach", "leads", "reports"])).max(3) }).parse(i)).handler(async ({ data, context }) => {
  const { data: result, error } = await context.supabase.rpc("client_approval_command", { _action: "settings", _data: data });
  if (error) throw new Error(error.message);
  return result;
});

export const decideClientManagerApproval = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth]).inputValidator((i: unknown) => z.object({ requestId: z.string().uuid().optional(), reportId: z.string().uuid().optional(), decision: z.enum(["approved", "rejected"]) }).refine(v => Boolean(v.requestId) !== Boolean(v.reportId)).parse(i)).handler(async ({ data, context }) => {
  const { data: result, error } = await context.supabase.rpc("client_approval_command", { _action: data.requestId ? "decide_request" : "decide_report", _data: data });
  if (error) throw new Error(error.message);
  return result;
});
