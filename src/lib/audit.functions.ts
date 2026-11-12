import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { auditRowsToCsv, type AuditCsvRow } from "./org-audit";

const filterInput = z.object({
  orgId: z.string().uuid(), actorId: z.string().uuid().optional(), spaceId: z.string().uuid().optional(),
  action: z.string().trim().max(100).optional(), from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
});
type AuditContext = { supabase: any; userId: string }; // eslint-disable-line @typescript-eslint/no-explicit-any
async function requireAuditReader(context: AuditContext, orgId: string) {
  const { data: role, error } = await context.supabase.rpc("workspace_role", { _org: orgId });
  if (error || !["owner", "admin"].includes(role)) throw new Error("Owner or admin required");
}
function filtered(context: AuditContext, data: z.infer<typeof filterInput>, limit: number) {
  let query = context.supabase.from("org_audit_events").select("created_at,actor_id,action,target_type,target_id,space_id,metadata").eq("org_id", data.orgId).order("created_at", { ascending: false }).limit(limit);
  if (data.actorId) query = query.eq("actor_id", data.actorId);
  if (data.spaceId) query = query.eq("space_id", data.spaceId);
  if (data.action) query = query.ilike("action", `%${data.action.replaceAll("%", "").replaceAll(",", "")}%`);
  if (data.from) query = query.gte("created_at", `${data.from}T00:00:00Z`);
  if (data.to) query = query.lte("created_at", `${data.to}T23:59:59.999Z`);
  return query;
}

export const listOrgAudit = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth]).inputValidator(filterInput).handler(async ({ data, context }) => {
  await requireAuditReader(context, data.orgId);
  const { data: rows, error } = await filtered(context, data, 500);
  if (error) throw error;
  return rows as AuditCsvRow[];
});

export const exportOrgAudit = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth]).inputValidator(filterInput).handler(async ({ data, context }) => {
  await requireAuditReader(context, data.orgId);
  const { data: rows, error } = await filtered(context, data, 5000);
  if (error) throw error;
  const { error: auditError } = await context.supabase.rpc("audit_org_export", { _org: data.orgId, _count: rows.length });
  if (auditError) throw auditError;
  return { csv: auditRowsToCsv(rows as AuditCsvRow[]), filename: `rover-audit-${data.orgId}-${new Date().toISOString().slice(0, 10)}.csv` };
});
