import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { z } from "zod";
import { scopeInput } from "./rover-scope";
import { viewFiltersSchema } from "./prospect-views";

const scoped = z.object({ scope: scopeInput });
const saveInput = z.object({ id: z.string().uuid().optional(), name: z.string().trim().min(1).max(80), filters: viewFiltersSchema, scope: scopeInput });
type SavedView = import("@/integrations/supabase/types").Database["public"]["Tables"]["prospect_saved_views"]["Row"];

export const listProspectViews = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => scoped.parse(input))
  .handler(async ({ data, context }) => {
    const { resolveScope, applyScope } = await import("./rover-scope.server");
    const r = await resolveScope(context, data.scope, "read");
    const { data: rows, error } = await applyScope(r.read.from("prospect_saved_views").select("*"), r.scope, r.userId).order("name");
    if (error) throw new Error("Could not load saved views.");
    return (rows ?? []) as SavedView[];
  });

export const saveProspectView = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => saveInput.parse(input))
  .handler(async ({ data, context }) => {
    const { enforceRateLimit } = await import("./rate-limit.server");
    await enforceRateLimit(context.userId, "write");
    const { resolveScope } = await import("./rover-scope.server");
    const r = await resolveScope(context, data.scope, "edit");
    if (r.scope.kind === "client" && !["owner", "admin", "manager"].includes(r.role ?? "")) throw new Error("Only owners, admins and managers manage shared views.");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const values = {
      user_id: context.userId,
      org_id: r.scope.kind === "client" ? r.scope.orgId : null,
      space_id: r.scope.kind === "client" ? r.scope.spaceId : null,
      name: data.name,
      filters: data.filters,
      updated_at: new Date().toISOString(),
    };
    const query = data.id
      ? supabaseAdmin.from("prospect_saved_views").update(values).eq("id", data.id).eq("user_id", context.userId)
      : supabaseAdmin.from("prospect_saved_views").insert(values);
    const { data: row, error } = await query.select().single();
    if (error || !row) throw new Error("Could not save this view. Choose a unique name and try again.");
    return row as SavedView;
  });

export const deleteProspectView = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({ id: z.string().uuid(), scope: scopeInput }).parse(input))
  .handler(async ({ data, context }) => {
    const { enforceRateLimit } = await import("./rate-limit.server");
    await enforceRateLimit(context.userId, "write");
    const { resolveScope } = await import("./rover-scope.server");
    const r = await resolveScope(context, data.scope, "edit");
    if (r.scope.kind === "client" && !["owner", "admin", "manager"].includes(r.role ?? "")) throw new Error("Only owners, admins and managers manage shared views.");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const query = supabaseAdmin.from("prospect_saved_views").delete().eq("id", data.id);
    const scopedQuery = r.scope.kind === "client" ? query.eq("org_id", r.scope.orgId).eq("space_id", r.scope.spaceId) : query.eq("user_id", context.userId).is("org_id", null);
    const { error } = await scopedQuery;
    if (error) throw new Error("Could not delete this view.");
    return { ok: true };
  });
