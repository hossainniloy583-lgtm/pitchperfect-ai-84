import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import ReactMarkdown from "react-markdown";
import { formatDistanceToNow, format } from "date-fns";
import { toast } from "sonner";
import { ArrowUp, Check, CircleStop, ExternalLink, Mail, Pause, Play, RotateCcw, Search, SkipForward, Users, X, PanelRight, Pencil, Send } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import { resolveAgent, useAgentIdentities, ARTIFACT_LABELS, MISSION_STATUS_LABEL, MISSION_TEMPLATES, type AgentId } from "@/lib/agents/registry";
import { artifactAction, controlMission, createMission, getMission, getMissionTrace, listMissions, sendMissionMessage, tickMission } from "@/lib/agents.functions";
import { canApprove } from "@/lib/agents/policy";
import { KnowledgeReceipt } from "@/components/knowledge-receipt";

const ACTIVE = new Set(["running", "planning"]);

function AgentAvatar({ agent, size = 32, pulse }: { agent: string; size?: number; pulse?: boolean }) {
  const resolve = useAgentIdentities();
  if (agent === "user") {
    return <div className="grid shrink-0 place-items-center rounded-full bg-primary text-primary-foreground text-xs font-semibold" style={{ width: size, height: size }}>You</div>;
  }
  const def = resolve(agent);
  return (
    <div className="relative shrink-0">
      {def.avatarUrl
        ? <img src={def.avatarUrl} alt={def.name} className="rounded-full object-cover" style={{ width: size, height: size, boxShadow: `0 0 0 2px ${def.color}` }} />
        : <div className="grid place-items-center rounded-full bg-card text-[11px] font-semibold text-foreground" style={{ width: size, height: size, boxShadow: `0 0 0 2px ${def.color}` }}>{def.initials}</div>}
      {pulse && <span className="absolute -right-0.5 -bottom-0.5 h-2.5 w-2.5 animate-pulse rounded-full ring-2 ring-background" style={{ background: def.color }} />}
    </div>
  );
}

// ------------------------------------------------------------ prospect tab
export function RoverTeamTab({ prospectId, businessName }: { prospectId: string; businessName: string }) {
  const navigate = useNavigate();
  const [mode, setMode] = useState<"mission" | "chat">("mission");
  const [text, setText] = useState("");
  const [q, setQ] = useState("");
  const { data: missions = [], isLoading } = useQuery({ queryKey: ["missions", prospectId], queryFn: () => listMissions({ data: { prospectId } }) });
  const create = useMutation({
    mutationFn: (goal: string) => createMission({ data: { prospectId, goal, kind: mode } }),
    onSuccess: (r) => navigate({ to: "/prospects/$id/agents/$missionId", params: { id: prospectId, missionId: r.id } }),
    onError: (e: Error) => toast.error(e.message),
  });
  const filtered = missions.filter((m) => !q || `${m.title} ${m.goal}`.toLowerCase().includes(q.toLowerCase()));

  return (
    <div className="mt-5 space-y-6">
      <section className="rounded-xl border border-border bg-card p-4 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold">Rover Team</h2>
            <p className="text-sm text-muted-foreground">Your digital team for {businessName}. Ask a quick question or give them a mission.</p>
          </div>
          <div className="inline-flex rounded-lg border border-border p-0.5 text-sm">
            {(["chat", "mission"] as const).map((m) => (
              <button key={m} type="button" onClick={() => setMode(m)} className={cn("rounded-md px-3 py-1.5 transition-colors", mode === m ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground")}>
                {m === "chat" ? "Ask Rover" : "Start Mission"}
              </button>
            ))}
          </div>
        </div>
        <form
          className="mt-4 flex items-end gap-2"
          onSubmit={(e) => { e.preventDefault(); if (text.trim().length > 1) create.mutate(text.trim()); }}
        >
          <Textarea
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); if (text.trim().length > 1) create.mutate(text.trim()); } }}
            placeholder={mode === "mission" ? "What do you want the Rover team to accomplish?" : "Ask Rover anything about this prospect"}
            className="min-h-[52px] resize-none"
            maxLength={1500}
          />
          <Button type="submit" size="icon" className="h-[52px] w-[52px] shrink-0" disabled={create.isPending || text.trim().length < 2} aria-label="Send">
            <ArrowUp className="h-4 w-4" />
          </Button>
        </form>
        {create.isPending && <p className="mt-2 text-xs text-muted-foreground">{mode === "mission" ? "Rover Lead is building a plan…" : "Rover is thinking…"}</p>}
        {mode === "mission" && (
          <div className="mt-3 flex flex-wrap gap-2">
            {MISSION_TEMPLATES.map((t) => (
              <button key={t.label} type="button" onClick={() => setText(t.goal)} className="rounded-full border border-border px-3 py-1 text-xs text-muted-foreground transition-colors hover:border-primary/40 hover:text-foreground">
                {t.label}
              </button>
            ))}
          </div>
        )}
        <p className="mt-3 text-xs text-muted-foreground">Missions use Rover AI usage. Paid actions like revealing an email always ask first and show their cost.</p>
      </section>

      <section>
        <div className="flex items-center justify-between gap-3">
          <h3 className="text-sm font-semibold">Previous missions</h3>
          <div className="relative w-56">
            <Search className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-muted-foreground" />
            <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search missions" className="h-9 pl-8 text-sm" />
          </div>
        </div>
        {isLoading ? <p className="mt-3 text-sm text-muted-foreground">Loading…</p> : filtered.length === 0 ? (
          <p className="mt-3 rounded-lg border border-dashed border-border p-6 text-center text-sm text-muted-foreground">No missions yet. Pick a template above to get started.</p>
        ) : (
          <ul className="mt-3 divide-y divide-border rounded-lg border border-border">
            {filtered.map((m) => {
              const agents = ((m.plan as { agents?: string[] })?.agents ?? (m.kind === "chat" ? ["lead"] : [])) as string[];
              return (
                <li key={m.id}>
                  <Link to="/prospects/$id/agents/$missionId" params={{ id: prospectId, missionId: m.id }} className="flex items-center gap-3 px-4 py-3 transition-colors hover:bg-muted/40">
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium">{m.title}</p>
                      <p className="text-xs text-muted-foreground">{m.kind === "chat" ? "Ask Rover" : MISSION_STATUS_LABEL[m.status] ?? m.status} · {format(new Date(m.created_at), "d MMM")} · {m.artifacts} output{m.artifacts === 1 ? "" : "s"}</p>
                    </div>
                    <div className="flex -space-x-1.5">{agents.slice(0, 6).map((a) => <AgentAvatar key={a} agent={a} size={22} />)}</div>
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}

// ------------------------------------------------------------ mission room
type MissionData = Awaited<ReturnType<typeof getMission>>;

export function MissionRoom({ prospectId, missionId }: { prospectId: string; missionId: string }) {
  useAgentIdentities();
  const qc = useQueryClient();
  const key = ["mission", missionId];
  const { data, isLoading, error } = useQuery({
    queryKey: key,
    queryFn: () => getMission({ data: { id: missionId } }),
    refetchInterval: (q) => (q.state.data && ACTIVE.has(q.state.data.mission.status) ? 2500 : false),
  });
  const { data: missions = [] } = useQuery({ queryKey: ["missions", prospectId], queryFn: () => listMissions({ data: { prospectId } }) });
  const refresh = () => qc.invalidateQueries({ queryKey: key });

  // Drive the orchestrator one step at a time while the mission runs.
  const ticking = useRef(false);
  const status = data?.mission.status;
  useEffect(() => {
    if (status !== "running" || ticking.current) return;
    let cancelled = false;
    ticking.current = true;
    (async () => {
      try {
        for (let i = 0; i < 40 && !cancelled; i++) {
          const r = await tickMission({ data: { id: missionId } });
          await refresh();
          if (!r || r.state !== "running") {
            if (r?.state === "retry") { await new Promise((res) => setTimeout(res, 8000)); continue; }
            if (r?.state === "completed") toast.success("Mission complete");
            break;
          }
        }
      } catch (e) {
        toast.error(e instanceof Error ? e.message : "Rover Team paused.");
      } finally {
        ticking.current = false;
        qc.invalidateQueries({ queryKey: ["missions", prospectId] });
      }
    })();
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [status, missionId]);

  const [text, setText] = useState("");
  const send = useMutation({
    mutationFn: (t: string) => sendMissionMessage({ data: { id: missionId, text: t } }),
    onMutate: () => setText(""),
    onSettled: refresh,
  });
  const control = useMutation({
    mutationFn: (v: { action: "start" | "pause" | "resume" | "stop" | "retry" | "skip"; taskId?: string }) => controlMission({ data: { id: missionId, ...v } }),
    onSettled: refresh,
    onError: (e: Error) => toast.error(e.message),
  });

  const scroller = useRef<HTMLDivElement>(null);
  const count = data?.messages.length ?? 0;
  useEffect(() => { scroller.current?.scrollTo({ top: scroller.current.scrollHeight, behavior: "smooth" }); }, [count, send.isPending]);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  useEffect(() => { inputRef.current?.focus(); }, [missionId, send.isSuccess]);

  if (isLoading) return <p className="p-6 text-sm text-muted-foreground">Loading mission…</p>;
  if (error || !data) return <p className="p-6 text-sm text-destructive">This mission could not be loaded.</p>;

  const m = data.mission;
  const isChat = m.kind === "chat";
  const runningTask = data.tasks.find((t) => t.status === "running");
  const side = <SidePanels data={data} onChanged={refresh} />;

  return (
    <div className="grid gap-4 lg:grid-cols-[220px_minmax(0,1fr)_320px]">
      {/* history */}
      <aside className="hidden lg:block">
        <Link to="/prospects/$id" params={{ id: prospectId }} className="text-xs text-muted-foreground hover:text-foreground">← Back to prospect</Link>
        <p className="mt-4 mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Missions</p>
        <ul className="space-y-1">
          {missions.map((x) => (
            <li key={x.id}>
              <Link to="/prospects/$id/agents/$missionId" params={{ id: prospectId, missionId: x.id }} className={cn("block rounded-md px-2.5 py-2 text-sm transition-colors", x.id === missionId ? "bg-muted font-medium" : "text-muted-foreground hover:bg-muted/50")}>
                <span className="line-clamp-1">{x.title}</span>
                <span className="text-[11px] text-muted-foreground">{x.kind === "chat" ? "Ask Rover" : MISSION_STATUS_LABEL[x.status]}</span>
              </Link>
            </li>
          ))}
        </ul>
      </aside>

      {/* conversation */}
      <section className="flex min-h-[70vh] flex-col rounded-xl border border-border bg-card">
        <header className="flex flex-wrap items-center gap-2 border-b border-border px-4 py-3">
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-semibold">{m.title}</p>
            <p className="text-xs text-muted-foreground">
              {isChat ? "Ask Rover" : runningTask ? `Your Rover Team is working · ${resolveAgent(runningTask.agent).name} ${resolveAgent(runningTask.agent).working.toLowerCase()}…` : MISSION_STATUS_LABEL[m.status]}
            </p>
          </div>
          {!isChat && (
            <div className="flex items-center gap-1.5">
              {m.status === "running" && <Button size="sm" variant="outline" onClick={() => control.mutate({ action: "pause" })}><Pause className="mr-1 h-3.5 w-3.5" />Pause</Button>}
              {(m.status === "paused" || m.status === "needs_input") && <Button size="sm" variant="outline" onClick={() => control.mutate({ action: "resume" })}><Play className="mr-1 h-3.5 w-3.5" />Resume</Button>}
              {["running", "paused", "needs_input", "awaiting_plan"].includes(m.status) && <Button size="sm" variant="ghost" onClick={() => control.mutate({ action: "stop" })}><CircleStop className="mr-1 h-3.5 w-3.5" />Stop</Button>}
            </div>
          )}
          {!isChat && <MissionTimeline missionId={m.id} live={ACTIVE.has(m.status)} />}
          <Sheet>
            <SheetTrigger asChild><Button size="sm" variant="outline" className="lg:hidden"><PanelRight className="mr-1 h-3.5 w-3.5" />Outputs</Button></SheetTrigger>
            <SheetContent side="right" className="w-[92vw] overflow-y-auto sm:max-w-md"><SheetHeader><SheetTitle>Mission details</SheetTitle></SheetHeader>{side}</SheetContent>
          </Sheet>
        </header>

        <div ref={scroller} className="flex-1 space-y-5 overflow-y-auto px-4 py-5" style={{ maxHeight: "65vh" }}>
          {data.messages.map((msg) => {
            const meta = (msg.meta ?? {}) as { kind?: string; verdict?: string; task_id?: string; options?: string[] };
            const def = resolveAgent(msg.agent);
            const mine = msg.agent === "user";
            return (
              <div key={msg.id} className={cn("flex gap-3", mine && "flex-row-reverse")}>
                <AgentAvatar agent={msg.agent} />
                <div className={cn("min-w-0 max-w-[85%]", mine && "text-right")}>
                  <p className="text-xs">
                    <span className="font-semibold" style={def ? { color: def.color } : undefined}>{mine ? "You" : def?.name ?? msg.agent}</span>
                    <span className="ml-2 text-muted-foreground">{formatDistanceToNow(new Date(msg.created_at), { addSuffix: true })}</span>
                    {meta.verdict && <Badge variant="outline" className="ml-2 text-[10px]" style={{ borderColor: "var(--agent-verifier)" }}>{meta.verdict}</Badge>}
                    {(meta as { trace_id?: string }).trace_id && <span className="ml-2 text-[10px] text-muted-foreground">· recorded step (see Timeline)</span>}
                  </p>
                  <div className={cn("prose prose-sm mt-1 max-w-none text-sm text-foreground dark:prose-invert", mine && "inline-block rounded-2xl bg-primary px-3.5 py-2 text-left text-primary-foreground prose-p:text-primary-foreground")}>
                    <ReactMarkdown>{msg.content}</ReactMarkdown>
                  </div>
                  {meta.kind === "plan" && m.status === "awaiting_plan" && (
                    <PlanCard data={data} onStart={() => control.mutate({ action: "start" })} onSaved={refresh} />
                  )}
                  {meta.kind === "failure" && m.status === "needs_input" && meta.task_id && (
                    <div className="mt-2 flex flex-wrap gap-2">
                      <Button size="sm" variant="outline" onClick={() => control.mutate({ action: "retry", taskId: meta.task_id as string })}><RotateCcw className="mr-1 h-3.5 w-3.5" />Retry</Button>
                      <Button size="sm" variant="outline" onClick={() => control.mutate({ action: "skip", taskId: meta.task_id as string })}><SkipForward className="mr-1 h-3.5 w-3.5" />Skip and continue</Button>
                      <Button size="sm" variant="ghost" onClick={() => { setText("Here's a known contact: "); inputRef.current?.focus(); }}>Give a known contact</Button>
                    </div>
                  )}
                </div>
              </div>
            );
          })}
          {(send.isPending || runningTask || m.status === "planning") && (
            <div className="flex items-center gap-3 text-sm text-muted-foreground">
              <AgentAvatar agent={runningTask?.agent ?? "lead"} pulse />
              <span>{runningTask ? `${resolveAgent(runningTask.agent).name} is ${resolveAgent(runningTask.agent).working.toLowerCase()}…` : "Rover Lead is thinking…"}</span>
            </div>
          )}
        </div>

        <form
          className="border-t border-border p-3"
          onSubmit={(e) => { e.preventDefault(); if (text.trim()) send.mutate(text.trim()); }}
        >
          <div className="flex items-end gap-2">
            <Textarea
              ref={inputRef}
              value={text}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); if (text.trim()) send.mutate(text.trim()); } }}
              placeholder={isChat ? "Ask a follow-up…" : "Message the team, or @Writer, @Researcher, @Scout, @Strategist, @Verifier"}
              className="min-h-[48px] resize-none"
              maxLength={2000}
            />
            <Button type="submit" size="icon" className="h-12 w-12 shrink-0" disabled={!text.trim() || send.isPending} aria-label="Send"><ArrowUp className="h-4 w-4" /></Button>
          </div>
          {!isChat && (
            <div className="mt-2 flex flex-wrap gap-1.5">
              {["Writer", "Researcher", "Scout", "Strategist", "Verifier"].map((h) => (
                <button key={h} type="button" onClick={() => { setText((t) => `${t}${t && !t.endsWith(" ") ? " " : ""}@${h} `); inputRef.current?.focus(); }} className="rounded-full border border-border px-2 py-0.5 text-[11px] text-muted-foreground hover:text-foreground">@{h}</button>
              ))}
            </div>
          )}
        </form>
      </section>

      <aside className="hidden lg:block">{side}</aside>
    </div>
  );
}

function PlanCard({ data, onStart, onSaved }: { data: MissionData; onStart: () => void; onSaved: () => void }) {
  const plan = data.mission.plan as { steps?: { agent: string; instruction: string }[]; billable?: string[] };
  const [editing, setEditing] = useState(false);
  const [steps, setSteps] = useState(plan.steps ?? []);
  const save = useMutation({
    mutationFn: () => controlMission({ data: { id: data.mission.id, action: "edit_plan", steps: steps.filter((s) => s.instruction.trim()) as never } }),
    onSuccess: () => { setEditing(false); onSaved(); toast.success("Plan updated"); },
    onError: (e: Error) => toast.error(e.message),
  });
  return (
    <div className="mt-3 rounded-lg border border-border bg-background p-3 text-left">
      <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Mission plan</p>
      <ol className="mt-2 space-y-2">
        {steps.map((s, i) => (
          <li key={i} className="flex items-start gap-2 text-sm">
            <AgentAvatar agent={s.agent} size={22} />
            {editing ? (
              <div className="flex flex-1 gap-1">
                <Input value={s.instruction} onChange={(e) => setSteps(steps.map((x, j) => (j === i ? { ...x, instruction: e.target.value } : x)))} className="h-8 text-sm" />
                <Button size="icon" variant="ghost" className="h-8 w-8" onClick={() => setSteps(steps.filter((_, j) => j !== i))} aria-label="Remove step"><X className="h-3.5 w-3.5" /></Button>
              </div>
            ) : (
              <span><span className="font-medium" style={{ color: resolveAgent(s.agent).color }}>{resolveAgent(s.agent).name}</span> — {s.instruction}</span>
            )}
          </li>
        ))}
      </ol>
      {!!plan.billable?.length && <ul className="mt-3 space-y-0.5 text-xs text-muted-foreground">{plan.billable.map((b) => <li key={b}>• {b}</li>)}</ul>}
      <div className="mt-3 flex gap-2">
        {editing ? (
          <><Button size="sm" onClick={() => save.mutate()} disabled={save.isPending || !steps.length}>Save plan</Button><Button size="sm" variant="ghost" onClick={() => { setSteps(plan.steps ?? []); setEditing(false); }}>Cancel</Button></>
        ) : (
          <><Button size="sm" onClick={onStart}><Play className="mr-1 h-3.5 w-3.5" />Start Mission</Button><Button size="sm" variant="outline" onClick={() => setEditing(true)}><Pencil className="mr-1 h-3.5 w-3.5" />Edit Plan</Button></>
        )}
      </div>
    </div>
  );
}

const TASK_LABEL: Record<string, string> = { queued: "Waiting", running: "Working", completed: "Complete", failed: "Failed", cancelled: "Cancelled", waiting: "Waiting", blocked: "Blocked", needs_approval: "Needs approval" };

function SidePanels({ data, onChanged }: { data: MissionData; onChanged: () => void }) {
  const [open, setOpen] = useState<MissionData["artifacts"][number] | null>(null);
  const agentStates = useMemo(() => {
    const map = new Map<string, string>();
    for (const t of data.tasks) {
      const cur = map.get(t.agent);
      if (t.status === "running") map.set(t.agent, resolveAgent(t.agent).working ?? "Working");
      else if (!cur || cur === "Complete") map.set(t.agent, TASK_LABEL[t.status] ?? t.status);
    }
    for (const a of data.artifacts) if (a.status === "pending" && map.get(a.agent) === "Complete") map.set(a.agent, "Needs approval");
    return [...map.entries()];
  }, [data]);
  const u = data.usage as Record<string, number>;

  return (
    <div className="space-y-4">
      {!!data.tasks.length && (
        <Panel title="Mission plan">
          <ol className="space-y-1.5">
            {data.tasks.map((t) => (
              <li key={t.id} className="flex items-start gap-2 text-xs">
                <span className={cn("mt-1 h-2 w-2 shrink-0 rounded-full", t.status === "running" && "animate-pulse")} style={{ background: t.status === "completed" ? resolveAgent(t.agent).color : t.status === "failed" ? "var(--destructive)" : "var(--muted-foreground)", opacity: t.status === "cancelled" ? 0.3 : 1 }} />
                <span className={cn("flex-1", t.status === "cancelled" && "line-through opacity-60")}><span className="font-medium">{resolveAgent(t.agent).short}</span> · {t.instruction.slice(0, 90)}</span>
                <span className="text-muted-foreground">{TASK_LABEL[t.status]}</span>
              </li>
            ))}
          </ol>
        </Panel>
      )}
      {!!agentStates.length && (
        <Panel title="Active agents">
          <ul className="space-y-2">
            {agentStates.map(([a, s]) => (
              <li key={a} className="flex items-center gap-2 text-sm">
                <AgentAvatar agent={a} size={24} pulse={s === resolveAgent(a).working} />
                <span className="flex-1">{resolveAgent(a).name}</span>
                <span className="text-xs text-muted-foreground">{s}</span>
              </li>
            ))}
          </ul>
        </Panel>
      )}
      <Panel title="Mission outputs">
        {data.artifacts.length === 0 ? <p className="text-xs text-muted-foreground">Outputs appear here as agents finish their work.</p> : (
          <ul className="space-y-2">
            {data.artifacts.map((a) => (
              <li key={a.id}>
                <button type="button" onClick={() => setOpen(a)} className="w-full rounded-lg border border-border p-2.5 text-left transition-colors hover:bg-muted/40" style={{ borderLeft: `3px solid ${resolveAgent(a.agent).color}` }}>
                  <p className="text-[11px] uppercase tracking-wide text-muted-foreground">{ARTIFACT_LABELS[a.kind] ?? a.kind}{a.verdict ? ` · ${a.verdict}` : ""}</p>
                  <p className="line-clamp-2 text-sm font-medium">{a.title}</p>
                  <p className="text-[11px] capitalize text-muted-foreground">{a.status}</p>
                </button>
              </li>
            ))}
          </ul>
        )}
      </Panel>
      <Panel title="Usage">
        <dl className="grid grid-cols-2 gap-y-1 text-xs">
          <dt className="text-muted-foreground">AI steps</dt><dd className="text-right">{u["ai"] ?? 0}</dd>
          <dt className="text-muted-foreground">Research requests</dt><dd className="text-right">{u["research"] ?? 0}</dd>
          <dt className="text-muted-foreground">Provider calls</dt><dd className="text-right">{u["provider"] ?? 0}</dd>
          <dt className="text-muted-foreground">Contact credits</dt><dd className="text-right">{u["contact_credit"] ?? 0}</dd>
        </dl>
      </Panel>
      {!!data.sources.length && (
        <Panel title={`Sources & evidence (${data.sources.length})`}>
          <ul className="space-y-2">
            {data.sources.map((s) => (
              <li key={s.id} className="text-xs">
                <span className={cn("mr-1 rounded px-1 py-0.5 text-[10px] font-medium uppercase", s.classification === "observed" ? "bg-primary/10 text-primary" : s.classification === "inferred" ? "bg-muted text-foreground" : "bg-muted text-muted-foreground")}>{s.classification}</span>
                {s.claim}
                <p className="mt-0.5 text-muted-foreground">
                  {resolveAgent(s.agent).short} · {s.confidence} confidence · {format(new Date(s.created_at), "d MMM HH:mm")}
                  {s.url && <a href={s.url} target="_blank" rel="noopener noreferrer" className="ml-1 inline-flex items-center gap-0.5 text-primary hover:underline">source<ExternalLink className="h-3 w-3" /></a>}
                </p>
                {s.snippet && <p className="mt-0.5 border-l-2 border-border pl-2 italic text-muted-foreground">{s.snippet}</p>}
              </li>
            ))}
          </ul>
        </Panel>
      )}
      <ArtifactDialog artifact={open} onClose={() => setOpen(null)} onChanged={onChanged} />
    </div>
  );
}

function Panel({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="rounded-xl border border-border bg-card p-3.5">
      <h4 className="mb-2.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground">{title}</h4>
      {children}
    </section>
  );
}

const EMAIL_TYPE: Record<string, string> = { verified_direct: "Verified direct email", probable: "Probable email · unverified", generic: "Generic company email", none: "No verified email" };

function ArtifactDialog({ artifact: a, onClose, onChanged }: { artifact: MissionData["artifacts"][number] | null; onClose: () => void; onChanged: () => void }) {
  const qc = useQueryClient();
  const [edit, setEdit] = useState<string | null>(null);
  const act = useMutation({
    mutationFn: (v: { action: "approve" | "reject" | "revise" | "reveal" | "mark_sent" | "edit"; body?: string }) => artifactAction({ data: { id: a!.id, version: a!.approval_version, ...v } }),
    onSuccess: (_r, v) => {
      toast.success({ approve: "Approved and saved", reject: "Rejected", revise: "Sent back for revision", reveal: "Reveal finished", mark_sent: "Marked as sent", edit: "Draft updated" }[v.action]);
      onChanged();
      qc.invalidateQueries({ queryKey: ["prospect"] });
      qc.invalidateQueries({ queryKey: ["me"] });
      if (v.action !== "edit" && v.action !== "reveal") onClose();
      setEdit(null);
    },
    onError: (e: Error) => toast.error(e.message),
  });
  if (!a) return null;
  const d = (a.data ?? {}) as { channel?: string | null; contact?: Record<string, string | null> | null };
  const c = d.contact;
  const isDraft = a.kind === "outreach" || a.kind === "follow_up";
  const pending = a.status === "pending";
  return (
    <Dialog open={!!a} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <p className="text-xs uppercase tracking-wide text-muted-foreground">{ARTIFACT_LABELS[a.kind]} · by {resolveAgent(a.agent).name}{a.verdict ? ` · Verifier: ${a.verdict}` : ""}</p>
          <DialogTitle>{a.title}</DialogTitle>
        </DialogHeader>
        {c && (
          <dl className="grid grid-cols-[120px_1fr] gap-y-1 rounded-lg border border-border p-3 text-sm">
            <dt className="text-muted-foreground">Name</dt><dd>{c["name"] ?? "Contact not verified"}</dd>
            <dt className="text-muted-foreground">Role</dt><dd>{c["role"] ?? "—"}</dd>
            <dt className="text-muted-foreground">LinkedIn</dt><dd>{c["linkedin_url"] ? <a className="text-primary hover:underline" href={c["linkedin_url"]} target="_blank" rel="noopener noreferrer">Profile</a> : "—"}</dd>
            <dt className="text-muted-foreground">Email</dt><dd>{c["email"] ?? "—"} <span className="text-xs text-muted-foreground">({EMAIL_TYPE[c["email_type"] ?? "none"]})</span></dd>
            <dt className="text-muted-foreground">Source</dt><dd>{c["source_url"] ? <a className="text-primary hover:underline" href={c["source_url"]} target="_blank" rel="noopener noreferrer">{c["source_url"]}</a> : "—"}</dd>
            <dt className="text-muted-foreground">Confidence</dt><dd>{c["confidence"] ?? "—"}</dd>
          </dl>
        )}
        {edit !== null ? (
          <Textarea value={edit} onChange={(e) => setEdit(e.target.value)} className="min-h-[220px]" />
        ) : (
          <div className="prose prose-sm max-w-none dark:prose-invert"><ReactMarkdown>{a.body}</ReactMarkdown></div>
        )}
        <KnowledgeReceipt ids={(a as { used_knowledge?: string[] }).used_knowledge} />
        <div className="flex flex-wrap gap-2 border-t border-border pt-3">
          {edit !== null ? (
            <><Button size="sm" onClick={() => act.mutate({ action: "edit", body: edit })} disabled={act.isPending}>Save draft</Button><Button size="sm" variant="ghost" onClick={() => setEdit(null)}>Cancel</Button></>
          ) : (
            <>
              {pending && !canApprove(a.verdict).allowed && <p className="w-full text-xs text-destructive">{canApprove(a.verdict).rule}</p>}
              {pending && <Button size="sm" onClick={() => act.mutate({ action: "approve" })} disabled={act.isPending || !canApprove(a.verdict).allowed}><Check className="mr-1 h-3.5 w-3.5" />{a.kind === "contact" ? "Approve & save contact" : isDraft ? "Approve draft" : "Approve & save"}</Button>}
              {a.kind === "contact" && c?.["name"] && !c?.["email"] && <Button size="sm" variant="outline" onClick={() => act.mutate({ action: "reveal" })} disabled={act.isPending}><Mail className="mr-1 h-3.5 w-3.5" />Find email — uses 1 contact credit if found</Button>}
              {isDraft && pending && <Button size="sm" variant="outline" onClick={() => setEdit(a.body)}><Pencil className="mr-1 h-3.5 w-3.5" />Edit</Button>}
              {isDraft && a.status !== "sent" && canApprove(a.verdict).allowed && <Button size="sm" variant="outline" onClick={() => { navigator.clipboard?.writeText(a.body); act.mutate({ action: "mark_sent" }); }} disabled={act.isPending}><Send className="mr-1 h-3.5 w-3.5" />Copy & mark as sent</Button>}
              <Button size="sm" variant="outline" onClick={() => act.mutate({ action: "revise" })} disabled={act.isPending}><RotateCcw className="mr-1 h-3.5 w-3.5" />{isDraft ? "Regenerate" : "Ask agent to revise"}</Button>
              {pending && <Button size="sm" variant="ghost" onClick={() => act.mutate({ action: "reject" })} disabled={act.isPending}><X className="mr-1 h-3.5 w-3.5" />Reject</Button>}
            </>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}

export { Users as RoverTeamIcon };

// ------------------------------------------------------------ run timeline
function MissionTimeline({ missionId, live }: { missionId: string; live: boolean }) {
  const [open, setOpen] = useState(false);
  const q = useQuery({ queryKey: ["mission-trace", missionId], queryFn: () => getMissionTrace({ data: { id: missionId } }), enabled: open, refetchInterval: open && live ? 4000 : false });
  const traces = q.data?.traces ?? [];
  const tasks = q.data?.tasks ?? [];
  const tokens = traces.reduce((n, t) => n + (t.tokens_in ?? 0) + (t.tokens_out ?? 0), 0);
  const tone = (r: string) => (r === "ok" ? "text-success" : r === "blocked" || r === "failed" || r === "timeout" ? "text-destructive" : "text-muted-foreground");
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <Button size="sm" variant="outline" onClick={() => setOpen(true)}>Timeline</Button>
      <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader><DialogTitle>Run timeline</DialogTitle></DialogHeader>
        {q.isLoading ? <p className="text-sm text-muted-foreground">Loading…</p> : (
          <div className="space-y-5 text-sm">
            <p className="text-xs text-muted-foreground">{tasks.length} steps · {traces.length} recorded actions · {tokens ? `${tokens.toLocaleString()} AI tokens` : "token counts not reported"}. Prompts and keys are never shown.</p>
            {tasks.map((t) => {
              const rows = traces.filter((x) => x.task_id === t.id);
              return (
                <div key={t.id} className="border-l-2 pl-3" style={{ borderColor: resolveAgent(t.agent).color }}>
                  <p className="font-medium">{t.position}. {resolveAgent(t.agent).name} <span className="ml-1 text-xs font-normal text-muted-foreground">{t.status}{t.attempts ? ` · attempt ${t.attempts}` : ""}{t.last_error_code ? ` · last error: ${t.last_error_code}` : ""}</span></p>
                  <p className="text-xs text-muted-foreground line-clamp-2">{t.instruction}</p>
                  {rows.length > 0 && (
                    <ul className="mt-1.5 space-y-0.5 text-xs">
                      {rows.map((r) => (
                        <li key={r.id} className="flex flex-wrap gap-x-2">
                          <span className="tabular-nums text-muted-foreground">{format(new Date(r.started_at), "HH:mm:ss")}</span>
                          <span className="font-medium">{r.tool}</span>
                          <span className={tone(r.result)}>{r.result}</span>
                          {r.decision === "blocked" && <span className="text-destructive">policy: {r.rule}</span>}
                          {r.duration_ms != null && <span className="text-muted-foreground">{(r.duration_ms / 1000).toFixed(1)}s</span>}
                          {(r.tokens_in || r.tokens_out) ? <span className="text-muted-foreground">{(r.tokens_in ?? 0) + (r.tokens_out ?? 0)} tokens</span> : null}
                          {r.source_count > 0 && <span className="text-muted-foreground">{r.source_count} sources</span>}
                          {r.attempt > 1 && <span className="text-muted-foreground">try {r.attempt}</span>}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              );
            })}
            {!tasks.length && <p className="text-muted-foreground">No steps yet.</p>}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
