import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

const W = z.object({ fit: z.number().min(0).max(100), need: z.number().min(0).max(100), timing: z.number().min(0).max(100), reachability: z.number().min(0).max(100), evidence: z.number().min(0).max(100) });

export const getScoreWeights = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((i: { workspaceId?: string | null }) => z.object({ workspaceId: z.string().uuid().nullable().optional() }).parse(i))
  .handler(async ({ data, context }) => {
    const { normalizeWeights, DEFAULT_WEIGHTS } = await import("./scoring");
    const { data: p } = await context.supabase.from("profiles").select("scoring_weights").eq("id", context.userId).maybeSingle();
    let raw: unknown = p?.scoring_weights ?? null;
    if (data.workspaceId) {
      const { data: ws } = await context.supabase.from("client_workspaces").select("score_weights").eq("id", data.workspaceId).eq("user_id", context.userId).maybeSingle();
      if (ws?.score_weights) raw = ws.score_weights;
    }
    return { weights: raw ? normalizeWeights(raw) : DEFAULT_WEIGHTS, custom: !!raw };
  });

export const setScoreWeights = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((i: { workspaceId?: string | null; weights: unknown | null }) => z.object({ workspaceId: z.string().uuid().nullable().optional(), weights: W.nullable() }).parse(i))
  .handler(async ({ data, context }) => {
    const { enforceRateLimit } = await import("./rate-limit.server");
    await enforceRateLimit(context.userId, "write");
    const { normalizeWeights } = await import("./scoring");
    const value = data.weights ? normalizeWeights(data.weights) : null;
    let q;
    if (data.workspaceId) {
      // Client workspaces are owner-read, server-write (like saveWorkspace): confirm ownership, then write.
      const { data: ws } = await context.supabase.from("client_workspaces").select("id").eq("id", data.workspaceId).eq("user_id", context.userId).maybeSingle();
      if (!ws) throw new Error("Workspace not found.");
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      q = supabaseAdmin.from("client_workspaces").update({ score_weights: value as never }).eq("id", ws.id).eq("user_id", context.userId);
    } else {
      q = context.supabase.from("profiles").update({ scoring_weights: value as never }).eq("id", context.userId);
    }
    const { error } = await q;
    if (error) throw new Error("Could not save scoring weights.");
    return { weights: value };
  });
