import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { z } from "zod";
import { scopeInput } from "./rover-scope";

export const findProspectDuplicates = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({ business_name: z.string().trim().min(1).max(200), website: z.string().max(2000).optional(), city: z.string().max(200).optional(), scope: scopeInput }).parse(input))
  .handler(async ({ data, context }) => {
    const { resolveScope } = await import("./rover-scope.server");
    const r = await resolveScope(context, data.scope, "read");
    const { findDuplicatesInScope } = await import("./prospect-duplicates.server");
    return findDuplicatesInScope(r, data);
  });

export const listProspectDuplicateGroups = createServerFn({ method: "GET" }).middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({ scope: scopeInput }).parse(input))
  .handler(async ({ data, context }) => {
    const { resolveScope } = await import("./rover-scope.server");
    const r = await resolveScope(context, data.scope, "read");
    const { data: groups, error } = await r.read.rpc("prospect_duplicate_candidates", { _org: r.scope.kind === "client" ? r.scope.orgId : null, _space: r.scope.kind === "client" ? r.scope.spaceId : null });
    if (error) throw new Error("Could not load possible duplicates.");
    return (groups ?? []) as { key: string; prospects: { id: string; name: string }[] }[];
  });

export const mergeProspects = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({ keepId: z.string().uuid(), dropId: z.string().uuid(), scope: scopeInput }).parse(input))
  .handler(async ({ data, context }) => {
    const { enforceRateLimit } = await import("./rate-limit.server");
    await enforceRateLimit(context.userId, "write");
    const { resolveScope } = await import("./rover-scope.server");
    const r = await resolveScope(context, data.scope, "edit");
    if (r.scope.kind === "client" && !["owner", "admin", "manager"].includes(r.role ?? "")) throw new Error("Only owners, admins and managers merge client prospects.");
    // The security-definer RPC uses auth.uid() for its final same-scope/role check; keep the caller's JWT.
    const { data: result, error } = await r.read.rpc("prospect_merge", { _keep: data.keepId, _drop: data.dropId });
    if (error) throw new Error("Could not merge these prospects. No changes were saved.");
    return result as { keep_id: string; merged: boolean };
  });
