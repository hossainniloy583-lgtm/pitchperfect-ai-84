import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import type { Json } from "@/integrations/supabase/types";

const uuid = z.string().uuid();
function checked<T>(r: { data: T; error: { message: string } | null }) { if (r.error) throw new Error(r.error.message); return r.data; }
/** Users see refusals and limits; everything else becomes a short generic error (no stack, no prompt). */
async function friendly<T>(fn: () => Promise<T>): Promise<T> {
  try { return await fn(); } catch (e) {
    const { RoverRefusal } = await import("./rover-chat.server");
    const { RateLimitError } = await import("./rate-limit.server");
    if (e instanceof RoverRefusal || e instanceof RateLimitError) throw new Error(e.message);
    console.error("[rover] request failed", e instanceof Error ? e.name : "unknown");
    throw new Error("Rover couldn't finish that. Please try again.");
  }
}

export const summonRover = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((input: { messageId: string }) => z.object({ messageId: uuid }).parse(input))
  .handler(async ({ data, context }) => friendly(async () => {
    const { summonRover: run } = await import("./rover-chat.server");
    return run({ supabase: context.supabase, userId: context.userId }, data.messageId);
  }));

export const decideRoverApproval = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((input: { runId: string; decision: "approve" | "reject" }) => z.object({ runId: uuid, decision: z.enum(["approve", "reject"]) }).parse(input))
  .handler(async ({ data, context }) => friendly(async () => {
    const { decideRoverApproval: decide } = await import("./rover-chat.server");
    return decide({ supabase: context.supabase, userId: context.userId }, data.runId, data.decision);
  }));

/** Run states for a channel, through the caller's RLS (channel readers only). No bodies exist on these rows. */
export const listRoverRuns = createServerFn({ method: "GET" }).middleware([requireSupabaseAuth])
  .inputValidator((input: { channelId: string }) => z.object({ channelId: uuid }).parse(input))
  .handler(async ({ data, context }) => checked(await context.supabase.from("workspace_agent_runs")
    .select("id,root_message_id,trigger_message_id,reply_message_id,summoner_id,intent,action,status,result_task_id,result_doc_id,created_at")
    .eq("channel_id", data.channelId).order("created_at", { ascending: false }).limit(100)) ?? []);

export const getTaskAgents = createServerFn({ method: "GET" }).middleware([requireSupabaseAuth])
  .inputValidator((input: { taskId: string }) => z.object({ taskId: uuid }).parse(input))
  .handler(async ({ data, context }) => checked(await context.supabase.from("task_agent_assignees")
    .select("id,task_id,agent_id,status,assigned_by,pending_status_id,last_run_at,runs,error_code,created_at").eq("task_id", data.taskId).order("created_at")) ?? []);

const agentCommand = z.discriminatedUnion("action", [
  z.object({ action: z.literal("assign"), taskId: uuid, agentId: z.enum(["scout", "researcher", "strategist", "writer", "manager", "verifier"]) }),
  z.object({ action: z.literal("unassign"), taskId: uuid, agentId: z.enum(["scout", "researcher", "strategist", "writer", "manager", "verifier"]) }),
  z.object({ action: z.enum(["approve_done", "reject_done", "rerun"]), assignmentId: uuid }),
]);
export const taskAgentCommand = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((input: z.input<typeof agentCommand>) => agentCommand.parse(input))
  .handler(async ({ data, context }) => {
    const { action, ...rest } = data;
    return checked(await context.supabase.rpc("agent_assign_command", { _action: action, _data: rest as Json }));
  });
