import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { SEARCH_LIMITS, SEARCH_TYPES } from "./inbox";
import { runSearch } from "./search-core";

const searchSchema = z.object({
  orgId: z.string().uuid(),
  q: z.string().trim().min(1).max(SEARCH_LIMITS.maxQuery),
  types: z.array(z.enum(SEARCH_TYPES)).max(SEARCH_TYPES.length).optional(),
});
export const search = createServerFn({ method: "GET" }).middleware([requireSupabaseAuth])
  .inputValidator((input: z.input<typeof searchSchema>) => searchSchema.parse(input))
  .handler(async ({ data, context }) => runSearch(context.supabase, context.userId, data));
