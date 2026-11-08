import { useCallback, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Bot, Check, ListTodo, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "./ui/button";
import { Checkbox } from "./ui/checkbox";
import { decideRoverApproval, getTaskAgents, listRoverRuns, summonRover, taskAgentCommand } from "@/lib/rover.functions";
import { AGENTS } from "@/lib/agents/registry";
import { canApproveRun } from "@/lib/agents/workspace-ladder";
import { ASSIGNABLE_AGENTS, type AssignableAgent } from "@/lib/agents/task-agent";

export type RoverRun = Awaited<ReturnType<typeof listRoverRuns>>[number];

/** Rover is always shown as a labelled bot, never as a person. */
export function RoverAuthor({ name = "Rover", compact = false }: { name?: string; compact?: boolean }) {
  return <span className="inline-flex items-center gap-2 text-sm font-semibold">
    <span aria-hidden="true" className={`inline-flex shrink-0 items-center justify-center rounded-md bg-primary text-primary-foreground ${compact ? "size-4" : "size-5"}`}><Bot className="size-3" /></span>
    {name}<span className="inline-flex h-4 items-center rounded-full bg-secondary px-1.5 text-[10px] font-medium text-secondary-foreground">Bot</span>
  </span>;
}

export function useRover(channelId: string | undefined) {
  const client = useQueryClient();
  const [thinking, setThinking] = useState<Set<string>>(new Set());
  const runs = useQuery({
    queryKey: ["rover-runs", channelId], enabled: Boolean(channelId),
    queryFn: () => listRoverRuns({ data: { channelId: channelId ?? "" } }),
    refetchInterval: q => (q.state.data?.some(r => r.status === "running") ? 3000 : 20000),
  });
  const summon = useCallback(async (messageId: string, rootId: string) => {
    setThinking(s => new Set(s).add(rootId));
    try {
      const result = await summonRover({ data: { messageId } });
      if (result && "notice" in result && result.notice && !result.posted) toast.info(result.notice);
    } catch (e) { toast.error(e instanceof Error ? e.message : "Rover couldn't finish that."); }
    finally {
      setThinking(s => { const next = new Set(s); next.delete(rootId); return next; });
      await Promise.all([client.invalidateQueries({ queryKey: ["rover-runs"] }), client.invalidateQueries({ queryKey: ["chat-thread"] }), client.invalidateQueries({ queryKey: ["work-tasks"] })]);
    }
  }, [client]);
  const list = runs.data ?? [];
  const isThinking = (rootId?: string) => rootId ? thinking.has(rootId) || list.some(r => r.root_message_id === rootId && r.status === "running") : thinking.size > 0 || list.some(r => r.status === "running");
  return { runs: list, summon, isThinking };
}

export function RoverRunCard({ run, userId, role, onOpenTask }: { run: RoverRun; userId: string; role: string; onOpenTask?: (id: string) => unknown }) {
  const client = useQueryClient();
  const [busy, setBusy] = useState(false);
  const canApprove = canApproveRun(run, userId, role);
  async function decide(decision: "approve" | "reject") {
    setBusy(true);
    try { await decideRoverApproval({ data: { runId: run.id, decision } }); toast.success(decision === "approve" ? "Approved" : "Declined"); }
    catch (e) { toast.error(e instanceof Error ? e.message : "Could not record the decision."); }
    finally { setBusy(false); await Promise.all([client.invalidateQueries({ queryKey: ["rover-runs"] }), client.invalidateQueries({ queryKey: ["chat-thread"] })]); }
  }
  if (run.status === "waiting_approval") return <div role="group" aria-label="Rover approval request" className="mt-2 rounded-md border border-warning/40 bg-warning/5 p-3">
    <p className="text-xs font-medium text-warning">Waiting for approval · {run.intent.replaceAll("_", " ")}</p>
    {canApprove ? <div className="mt-2 flex gap-2"><Button size="sm" disabled={busy} onClick={() => decide("approve")}><Check />Approve</Button><Button size="sm" variant="outline" disabled={busy} onClick={() => decide("reject")}><X />Decline</Button></div>
      : <p className="mt-1 text-xs text-muted-foreground">The person who asked or a manager can approve this.</p>}
  </div>;
  if (run.result_task_id && onOpenTask) return <Button variant="outline" size="sm" className="mt-2" onClick={() => onOpenTask(run.result_task_id as string)}><ListTodo />Open task</Button>;
  return null;
}

export function RoverThinking() {
  return <p role="status" className="flex items-center gap-2 py-2 text-xs text-muted-foreground"><Bot className="size-3.5 animate-pulse text-primary" aria-hidden="true" />Rover is thinking…</p>;
}

const AGENT_STATUS: Record<string, string> = { queued: "Queued — the agent runner will pick this up shortly", running: "Working…", waiting_approval: "Waiting for approval", idle: "Finished its pass", failed: "Stopped" };
export function TaskAgentsPicker({ taskId, role, userId, statusName, names }: { taskId: string; role: string; userId: string; statusName: (id: string | null) => string; names: Record<string, string> }) {
  const client = useQueryClient();
  const [busy, setBusy] = useState(false);
  const agents = useQuery({ queryKey: ["work-task-agents", taskId], queryFn: () => getTaskAgents({ data: { taskId } }), refetchInterval: q => (q.state.data?.some(a => a.status === "queued" || a.status === "running") ? 5000 : false) });
  const rows = agents.data ?? [];
  const manager = ["owner", "admin", "manager"].includes(role);
  async function run(input: Parameters<typeof taskAgentCommand>[0]["data"], ok?: string) {
    setBusy(true);
    try { await taskAgentCommand({ data: input }); if (ok) toast.success(ok); }
    catch (e) { toast.error(e instanceof Error ? e.message : "Could not update the agent."); }
    finally { setBusy(false); await Promise.all(["work-task-agents", "work-comments", "work-activity", "work-task", "work-tasks"].map(k => client.invalidateQueries({ queryKey: [k] }))); }
  }
  if (role === "guest") return null;
  return <section aria-label="Agents">
    <h3 className="mb-2 text-sm font-semibold">Agents</h3>
    <details className="rounded-md border border-border p-3"><summary className="cursor-pointer text-sm text-muted-foreground">{rows.length ? `${rows.length} agent${rows.length === 1 ? "" : "s"} assigned` : "Assign a Rover Teams agent"}</summary>
      <div className="mt-3 grid gap-2 sm:grid-cols-2">{ASSIGNABLE_AGENTS.map(id => { const on = rows.some(r => r.agent_id === id); return <label key={id} className="flex min-w-0 items-center gap-2 text-sm"><Checkbox checked={on} disabled={busy} aria-label={`Assign ${AGENTS[id].name}`} onCheckedChange={checked => void run(checked === true ? { action: "assign", taskId, agentId: id } : { action: "unassign", taskId, agentId: id }, checked === true ? `${AGENTS[id].name} assigned` : "Agent unassigned")} /><span aria-hidden="true" className="inline-flex size-5 shrink-0 items-center justify-center rounded-md bg-primary text-primary-foreground"><Bot className="size-3" /></span><span className="min-w-0 flex-1 truncate">{AGENTS[id].name}</span></label>; })}</div>
    </details>
    {rows.map(r => <div key={r.id} className="mt-2 rounded-md border border-border p-3 text-sm">
      <div className="flex flex-wrap items-center gap-2"><RoverAuthor name={AGENTS[r.agent_id as AssignableAgent]?.name ?? "Agent"} compact /><span className="text-xs text-muted-foreground">{AGENT_STATUS[r.status] ?? r.status}</span></div>
      {r.status === "waiting_approval" && <div className="mt-2 rounded-md border border-warning/40 bg-warning/5 p-2"><p className="text-xs">Move this task to <strong>{statusName(r.pending_status_id)}</strong>?</p>{r.assigned_by === userId || manager ? <div className="mt-2 flex gap-2"><Button size="sm" disabled={busy} onClick={() => void run({ action: "approve_done", assignmentId: r.id }, "Task moved")}><Check />Approve</Button><Button size="sm" variant="outline" disabled={busy} onClick={() => void run({ action: "reject_done", assignmentId: r.id }, "Declined")}><X />Decline</Button></div> : <p className="mt-1 text-xs text-muted-foreground">{names[r.assigned_by] ?? "The assigner"} or a manager can approve.</p>}</div>}
      {(r.status === "idle" || r.status === "failed") && <Button size="sm" variant="ghost" className="mt-1 px-0" disabled={busy} onClick={() => void run({ action: "rerun", assignmentId: r.id }, "Queued again")}>Run again</Button>}
    </div>)}
  </section>;
}
