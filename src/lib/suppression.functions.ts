import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { scopeInput } from "./rover-scope";

const input = z.object({ scope: scopeInput });
const entry = z.object({ kind: z.enum(["email", "domain"]), value: z.string().trim().min(3).max(320) });

export const listSuppressions = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth]).inputValidator(input).handler(async ({ data, context }) => {
  const { resolveScope, applyScope } = await import("./rover-scope.server");
  const r = await resolveScope(context, data.scope, "read");
  let query = r.read.from("suppression_entries").select("id,kind,value_hash,display,org_id,space_id,created_by,created_at");
  query = r.scope.kind === "client" ? query.eq("org_id", r.scope.orgId).or(`space_id.is.null,space_id.eq.${r.scope.spaceId}`) : applyScope(query, r.scope, r.userId);
  const { data: entries, error } = await query.order("created_at", { ascending: false }).limit(1000);
  if (error) throw new Error("Could not load suppression list");
  return { entries: entries ?? [], role: r.role ?? "owner" };
});

export const addSuppressions = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth]).inputValidator(input.extend({ entries: z.array(entry).min(1).max(500) })).handler(async ({ data, context }) => {
  const { resolveScope } = await import("./rover-scope.server");
  const r = await resolveScope(context, data.scope, "create");
  const scope = r.scope.kind === "client" ? { orgId: r.scope.orgId, spaceId: r.scope.spaceId } : {};
  const { data: result, error } = await context.supabase.rpc("suppression_command", { _action: data.entries.length === 1 ? "add" : "import", _data: { ...scope, ...(data.entries.length === 1 ? { entry: data.entries[0] } : { entries: data.entries }) } });
  if (error) throw new Error(error.message);
  return result;
});

export const removeSuppression = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth]).inputValidator(input.extend({ id: z.string().uuid(), orgWide: z.boolean().optional() })).handler(async ({ data, context }) => {
  const { resolveScope } = await import("./rover-scope.server");
  const r = await resolveScope(context, data.scope, data.scope ? "delete" : "edit");
  if (r.role && !["owner", "admin", "manager"].includes(r.role)) throw new Error("Members can add but cannot remove suppressions");
  const scope = r.scope.kind === "client" ? { orgId: r.scope.orgId, spaceId: data.orgWide ? null : r.scope.spaceId } : {};
  const { error } = await context.supabase.rpc("suppression_command", { _action: "remove", _data: { ...scope, id: data.id } });
  if (error) throw new Error(error.message);
  return { ok: true };
});
