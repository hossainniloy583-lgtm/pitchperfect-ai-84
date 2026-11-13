import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { z } from "zod";
import { scopeInput } from "./rover-scope";
import { prospectListInputSchema } from "./prospect-list";

const inputSchema = prospectListInputSchema.extend({ scope: scopeInput });

export const listProspectPage = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => inputSchema.parse(input))
  .handler(async ({ data, context }) => {
    const { runListProspectPage } = await import("./prospect-list.server");
    return runListProspectPage(data, context);
  });

export const listProspectIndustries = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({ scope: scopeInput }).parse(input))
  .handler(async ({ data, context }) => {
    const { resolveScope, applyScope } = await import("./rover-scope.server");
    const r = await resolveScope(context, data.scope, "read");
    const { data: rows, error } = await applyScope(r.read.from("prospects").select("industry"), r.scope, r.userId).order("industry").limit(5000);
    if (error) throw new Error("Could not load industry suggestions.");
    const values: string[] = (rows ?? []).map((row: { industry: string }) => row.industry).filter(Boolean);
    return [...new Set(values)].sort((a, b) => a.localeCompare(b)) as string[];
  });
