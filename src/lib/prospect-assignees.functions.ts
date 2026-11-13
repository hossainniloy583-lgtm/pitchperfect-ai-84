import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { z } from "zod";
import { scopeInput } from "./rover-scope";

const ids = z.array(z.string().uuid()).min(1).max(500).refine((value) => new Set(value).size === value.length, "Choose each prospect once.");

export const assignProspects = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({ prospectIds: ids, staffIds: z.array(z.string().uuid()).max(20).refine((value) => new Set(value).size === value.length, "Choose each staff member once."), scope: scopeInput }).parse(input))
  .handler(async ({ data, context }) => {
    const { enforceRateLimit } = await import("./rate-limit.server");
    await enforceRateLimit(context.userId, data.prospectIds.length > 10 ? "heavy_write" : "write");
    const { resolveScope } = await import("./rover-scope.server");
    const r = await resolveScope(context, data.scope, "edit");
    const org = r.scope.kind === "client" ? r.scope.orgId : null;
    const space = r.scope.kind === "client" ? r.scope.spaceId : null;
    const { data: result, error } = await r.read.rpc("prospect_assign_command", { _ids: data.prospectIds, _org: org, _space: space, _assignees: data.staffIds });
    if (error) throw new Error(error.message.includes("staff") || error.message.includes("Personal") ? error.message : "Could not assign these prospects.");
    return result as { assigned: number; examined: number };
  });
