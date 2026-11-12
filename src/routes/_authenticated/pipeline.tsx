import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useMemo, useRef, useState, type DragEvent, type ReactNode } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, Plus, Search, Sparkles } from "lucide-react";
import { toast } from "sonner";
import { z } from "zod";
import { AppShell } from "@/components/app-shell";
import { AccountDenied, useAccountScope } from "@/lib/account-scope";
import { CourtBadge } from "@/components/court-shared";
import { LockedPage, usePlan } from "@/components/plan-gate";
import { Skeleton } from "@/components/ui/skeleton";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import { updateProspect } from "@/lib/prospects.functions";
import { saveDeal } from "@/lib/crm.functions";
import { nextAction } from "@/lib/next-action";
import {
  closeProspect,
  completeNextStep,
  listPipeline,
  nurtureProspect,
  reopenProspect,
} from "@/lib/pipeline.functions";
import {
  PIPELINE_PHASES,
  compareByDue,
  daysInStage,
  dueLabel,
  dueState,
  formatMoney,
  idleDays,
  isClosed,
  isGoingCold,
  phaseForStatus,
  pipelineSummary,
  weightedValue,
  winRate,
  type DueState,
  type PipelinePhase,
} from "@/lib/pipeline";

export const Route = createFileRoute("/_authenticated/pipeline")({
  validateSearch: z.object({ workspace: z.string().uuid().optional(), prospect: z.string().uuid().optional().catch(undefined), account: z.string().uuid().optional().catch(undefined), account_org: z.string().uuid().optional().catch(undefined) }),
  head: () => ({
    meta: [
      { title: "Pipeline — Rover" },
      { name: "description", content: "Every prospect, its next step, and what needs you today." },
      { name: "robots", content: "noindex" },
      { property: "og:title", content: "Pipeline — Rover" },
      {
        property: "og:description",
        content: "Every prospect, its next step, and what needs you today.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: PipelinePage,
});

type Row = Awaited<ReturnType<typeof listPipeline>>[number] & { follow_up_step?: number | null };
type View = "board" | "list" | "today";
type Filter = "all" | "action" | "cold" | "top";
const LOST_REASONS = [
  "No response",
  "No budget",
  "Not a fit",
  "Bad timing",
  "Chose someone else",
  "Other",
] as const;
const DAY = 86_400_000;
function dayIso(days: number) {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  return new Date(d.getTime() + days * DAY).toISOString();
}
function ago(iso: string) {
  const d = Math.floor((Date.now() - Date.parse(iso)) / DAY);
  return d <= 0 ? "today" : d === 1 ? "1d ago" : `${d}d ago`;
}
function nextText(r: Row) {
  return r.next_action?.trim() || nextAction(r);
}
function rowDue(r: Row): DueState {
  return r.next_action ? dueState(r.next_action_due) : "none";
}
function rowCold(r: Row) {
  return isGoingCold(r.status, idleDays(r, r.last_activity_at));
}
const DUE_ROW: Record<DueState, string> = {
  overdue: "bg-[var(--pipeline-overdue)]",
  today: "bg-accent",
  upcoming: "bg-secondary",
  none: "bg-secondary",
};
const DUE_TEXT: Record<DueState, string> = {
  overdue: "text-destructive font-medium",
  today: "text-primary font-medium",
  upcoming: "text-muted-foreground",
  none: "text-muted-foreground",
};
function scoreCls(score: number | null) {
  if (score == null) return "bg-secondary text-muted-foreground";
  if (score >= 80) return "bg-accent text-primary";
  if (score >= 70) return "bg-secondary text-foreground/80";
  return "bg-secondary text-muted-foreground";
}

function PipelinePage() {
  const { can, loading } = usePlan();
  const { workspace, prospect } = Route.useSearch();
  const [view, setView] = useState<View>("board");
  const allowed = !loading && can("pipeline");
  const actions = allowed ? (
    <>
      <div
        className="inline-flex rounded-xl border border-border bg-card p-[3px]"
        aria-label="View"
      >
        {(["board", "list", "today"] as const).map((v) => (
          <Button
            key={v}
            variant="ghost"
            type="button"
            aria-pressed={view === v}
            onClick={() => setView(v)}
            className={cn(
              "min-h-9 rounded-[9px] px-3.5 text-[13px] font-medium capitalize text-muted-foreground transition-colors hover:text-foreground",
              view === v && "bg-accent text-primary hover:text-primary",
            )}
          >
            {v}
          </Button>
        ))}
      </div>
      <Button asChild>
        <Link to="/prospects/new">
          <Plus className="size-4" /> Add prospect
        </Link>
      </Button>
    </>
  ) : undefined;
  return (
    <AppShell
      title="Pipeline"
      subtitle={
        workspace
          ? "Client workspace pipeline"
          : "Every prospect, its next step, and what needs you today."
      }
      actions={actions}
    >
      {loading ? (
        <Skeleton className="h-96 w-full" />
      ) : allowed ? (
        <Pipeline view={view} workspace={workspace} prospect={prospect} />
      ) : (
        <LockedPage
          feature="pipeline"
          description="See every prospect by stage with one clear next step each, get reminded when follow-ups are due, and track deal value from first look to won."
        />
      )}
    </AppShell>
  );
}

function Pipeline({ view, workspace, prospect }: { view: View; workspace?: string | undefined; prospect?: string | undefined }) {
  const qc = useQueryClient();
  const acct = useAccountScope();
  const scope = acct.scope;
  const key = ["pipeline", workspace ?? "all", acct.key];
  const { data, isLoading: loadingRows, error: loadError } = useQuery({
    queryKey: key,
    queryFn: () => listPipeline({ data: workspace && !scope ? { workspace } : { scope } }),
    enabled: acct.ready,
    retry: false,
  });
  const isLoading = loadingRows || !acct.ready;
  const rows = useMemo(() => data ?? [], [data]);
  const [q, setQ] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const [showClosed, setShowClosed] = useState(false);
  const [selId, setSelId] = useState<string | null>(null);
  // Shared update cards link here. Only the owner's own pipeline contains the prospect, so for anyone else it opens nothing.
  const linked = useRef<string | null>(null);
  useEffect(() => {
    if (!prospect || isLoading || linked.current === prospect) return;
    linked.current = prospect;
    if (rows.some((r) => r.id === prospect)) setSelId(prospect);
    else toast.info("That prospect isn't in your pipeline. Only its owner can open it.");
  }, [prospect, isLoading, rows]);
  const [dragId, setDragId] = useState<string | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const [lost, setLost] = useState<{ id: string; nurture: boolean } | null>(null);
  const refresh = () => {
    void qc.invalidateQueries({ queryKey: ["pipeline"] });
    void qc.invalidateQueries({ queryKey: ["prospects"] });
  };
  const patchLocal = (id: string, patch: Partial<Row>) =>
    qc.setQueryData<Row[]>(key, (old) => old?.map((r) => (r.id === id ? { ...r, ...patch } : r)));
  async function move(id: string, phase: PipelinePhase) {
    const row = rows.find((r) => r.id === id);
    const status = phase.statuses[0];
    if (!row || !status || phaseForStatus(row.status)?.key === phase.key) return;
    const patch = {
      status,
      next_action: phase.defaultNext,
      next_action_due: dayIso(phase.defaultDueDays),
    };
    patchLocal(id, { ...patch, follow_up_step: 0, stage_changed_at: new Date().toISOString() });
    try {
      await updateProspect({ data: { id, patch, scope } });
      toast.success(`Moved to ${phase.label}. Next: ${phase.defaultNext}`);
    } catch {
      toast.error("We couldn't move that prospect");
    }
    refresh();
  }
  async function complete(id: string) {
    try {
      const res = await completeNextStep({ data: { prospectId: id, scope } });
      if (res.kind === "prompt_lost") {
        setLost({ id, nurture: true });
        return;
      }
      if (res.patch) patchLocal(id, res.patch);
      toast.success(res.toast);
    } catch {
      toast.error("We couldn't update that step");
    }
    refresh();
  }
  async function close(id: string, outcome: "won" | "lost", reason?: string) {
    const row = rows.find((r) => r.id === id);
    patchLocal(id, { status: outcome === "won" ? "Won" : "Lost" });
    setSelId(null);
    try {
      await closeProspect({ data: { prospectId: id, outcome, reason, scope } });
      toast.success(
        `${row?.business_name ?? "Prospect"} marked ${outcome}${reason ? ` · ${reason}` : ""}`,
      );
    } catch {
      toast.error("We couldn't close that prospect");
    }
    refresh();
  }
  async function reopen(id: string) {
    try {
      const res = await reopenProspect({ data: { prospectId: id, scope } });
      toast.success(`Reopened in ${phaseForStatus(res.status)?.label ?? res.status}`);
    } catch {
      toast.error("We couldn't reopen that prospect");
    }
    refresh();
  }
  async function nurture(id: string) {
    try {
      const res = await nurtureProspect({ data: { prospectId: id, scope } });
      toast.success(res.toast);
    } catch {
      toast.error("We couldn't schedule the check-in");
    }
    setLost(null);
    refresh();
  }
  const open = useMemo(() => rows.filter((r) => !isClosed(r.status)), [rows]);
  const closed = useMemo(() => rows.filter((r) => isClosed(r.status)), [rows]);
  const tests: Record<Filter, (r: Row) => boolean> = {
    all: () => true,
    action: (r) => ["overdue", "today"].includes(rowDue(r)),
    cold: rowCold,
    top: (r) => (r.opportunity_score ?? 0) >= 75,
  };
  const needle = q.trim().toLowerCase();
  const visible = open
    .filter((r) => (!needle || r.business_name.toLowerCase().includes(needle)) && tests[filter](r))
    .sort((a, b) => compareByDue(a, b));
  if (acct.denied || loadError) return <AccountDenied />;
  if (isLoading) return <Skeleton className="h-96 w-full" />;
  const s = pipelineSummary(rows);
  const sel = rows.find((r) => r.id === selId) ?? null;
  return (
    <div className="pipeline-view relative min-w-0">
      <Summary s={s} />
      <div className="pipeline-toolbar mb-4 flex flex-wrap items-center gap-2">
        <label className="flex min-h-10 w-full items-center gap-2 rounded-[10px] border border-border bg-card px-3 text-muted-foreground focus-within:border-ring focus-within:ring-[3px] focus-within:ring-ring/15 sm:w-64">
          <Search className="size-4 shrink-0" aria-hidden="true" />
          <input
            type="search"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search prospects"
            aria-label="Search prospects"
            className="min-h-9 w-full bg-transparent text-[13px] text-foreground outline-none placeholder:text-muted-foreground"
          />
        </label>
        {(
          [
            ["all", "All"],
            ["action", "Needs action"],
            ["cold", "Going cold"],
            ["top", "Score 75+"],
          ] as const
        ).map(([k, label]) => (
          <Button
            key={k}
            variant="outline"
            type="button"
            aria-pressed={filter === k}
            onClick={() => setFilter(filter === k && k !== "all" ? "all" : k)}
            className={cn(
              "inline-flex min-h-9 items-center gap-1.5 rounded-full border border-border bg-card px-3 text-[13px] text-foreground/80 transition-colors hover:border-foreground/20",
              filter === k &&
                "border-foreground bg-foreground text-card hover:border-foreground hover:bg-foreground hover:text-card",
            )}
          >
            {label}{" "}
            <span className="font-mono text-[11px] opacity-80">{open.filter(tests[k]).length}</span>
          </Button>
        ))}
        <div className="flex-1" />
        <Button
          variant="outline"
          aria-pressed={showClosed}
          onClick={() => setShowClosed((v) => !v)}
        >
          Closed · {closed.length}
        </Button>
      </div>
      {view === "board" && (
        <>
          <div className="pipeline-board-scroll overflow-x-auto pb-1.5">
            <div className="pipeline-board grid min-w-[980px] grid-cols-[repeat(5,minmax(184px,1fr))] gap-3 min-[900px]:min-w-0 min-[900px]:grid-cols-5">
              {PIPELINE_PHASES.map((phase) => {
                const items = visible.filter((r) => phaseForStatus(r.status)?.key === phase.key);
                const sum = items.reduce((n, r) => n + (r.deal_value ?? 0), 0);
                return (
                  <section
                    key={phase.key}
                    aria-label={phase.label}
                    onDragOver={(e) => {
                      e.preventDefault();
                      if (over !== phase.key) setOver(phase.key);
                    }}
                    onDrop={(e) => {
                      e.preventDefault();
                      const id = dragId ?? e.dataTransfer.getData("text/plain");
                      setDragId(null);
                      setOver(null);
                      if (id) void move(id, phase);
                    }}
                    className={cn(
                      "flex min-h-[520px] min-w-0 flex-col rounded-2xl border border-transparent bg-[var(--pipeline-column)] p-2.5 transition-colors",
                      over === phase.key && "border-ring bg-accent",
                    )}
                  >
                    <div className="flex flex-wrap items-baseline gap-2 px-1.5 pt-1 pb-2.5">
                      <h2 className="text-[13px] font-semibold">{phase.label}</h2>
                      <span className="font-mono text-xs text-muted-foreground">
                        {items.length}
                      </span>
                      {sum > 0 && (
                        <span className="ml-auto font-mono text-xs text-foreground/70">
                          {formatMoney(sum)}
                        </span>
                      )}
                    </div>
                    <div className="flex flex-1 flex-col gap-2">
                      {items.map((r) => (
                        <PipelineCard
                          key={r.id}
                          r={r}
                          dragging={dragId === r.id}
                          onOpen={() => setSelId(r.id)}
                          onComplete={() => void complete(r.id)}
                          onDragStart={(e) => {
                            e.dataTransfer.setData("text/plain", r.id);
                            e.dataTransfer.effectAllowed = "move";
                            setDragId(r.id);
                          }}
                          onDragEnd={() => {
                            setDragId(null);
                            setOver(null);
                          }}
                        />
                      ))}
                      {items.length === 0 && (
                        <div className="rounded-xl border-[1.5px] border-dashed border-[var(--pipeline-dashed)] px-3 py-6 text-center text-[12.5px] text-muted-foreground">
                          {dragId ? "Drop here" : phase.emptyHint}
                        </div>
                      )}
                    </div>
                  </section>
                );
              })}
            </div>
          </div>
          {dragId && (
            <div className="mt-3 grid grid-cols-2 gap-3">
              {(["won", "lost"] as const).map((o) => (
                <section
                  key={o}
                  aria-label={`Mark ${o}`}
                  onDragOver={(e) => {
                    e.preventDefault();
                    if (over !== o) setOver(o);
                  }}
                  onDrop={(e) => {
                    e.preventDefault();
                    const id = dragId ?? e.dataTransfer.getData("text/plain");
                    setDragId(null);
                    setOver(null);
                    if (!id) return;
                    if (o === "won") void close(id, "won");
                    else setLost({ id, nurture: false });
                  }}
                  className={cn(
                    "rounded-2xl border-[1.5px] border-dashed p-[18px] text-center text-sm font-medium",
                    o === "won"
                      ? "border-success bg-[var(--pipeline-won-zone)] text-success"
                      : "border-destructive bg-[var(--pipeline-lost-zone)] text-destructive",
                    over === o && "border-solid",
                  )}
                >
                  Drop here to mark {o}
                </section>
              ))}
            </div>
          )}
        </>
      )}
      {view === "list" && <ListView rows={visible} onOpen={setSelId} onComplete={complete} />}
      {view === "today" && (
        <TodayView rows={visible} all={rows} onOpen={setSelId} onComplete={complete} />
      )}
      {showClosed && <ClosedList rows={closed} onOpen={setSelId} onReopen={reopen} />}
      <DetailSheet
        row={sel}
        onClose={() => setSelId(null)}
        onMove={move}
        onComplete={complete}
        onWon={(id) => void close(id, "won")}
        onLost={(id) => setLost({ id, nurture: false })}
        patchLocal={patchLocal}
        refresh={refresh}
      />
      <LostDialog
        row={lost ? (rows.find((r) => r.id === lost.id) ?? null) : null}
        nurture={lost?.nurture ?? false}
        onCancel={() => setLost(null)}
        onNurture={nurture}
        onConfirm={(id, reason) => {
          setLost(null);
          void close(id, "lost", reason);
        }}
      />
    </div>
  );
}

function Summary({ s }: { s: ReturnType<typeof pipelineSummary> }) {
  const cells: { label: string; value: ReactNode; sub: string; tone?: string | undefined }[] = [
    { label: "Open deals", value: s.openCount, sub: `${s.waitingReview} waiting for review` },
    {
      label: "Pipeline value",
      value: formatMoney(s.value) ?? "$0",
      sub: `Weighted ${formatMoney(s.weighted) ?? "$0"} by stage${s.noValue ? ` · ${s.noValue} without value` : ""}`,
    },
    {
      label: "Needs action",
      value: s.overdue + s.today,
      sub: s.overdue ? `${s.overdue} overdue, ${s.today} due today` : `${s.today} due today`,
      tone: s.overdue ? "text-destructive" : undefined,
    },
    {
      label: "Going cold",
      value: s.cold,
      sub: "No activity past the stage limit",
      tone: s.cold ? "text-[var(--pipeline-cold-ink)]" : undefined,
    },
  ];
  return (
    <section
      aria-label="Pipeline summary"
      className="mb-5 grid grid-cols-2 overflow-hidden rounded-2xl border border-border bg-card min-[900px]:grid-cols-4"
    >
      {cells.map((c, i) => (
        <div
          key={c.label}
          className={cn(
            "min-w-0 border-border px-5 py-4",
            i % 2 === 0 && "border-r",
            i < 2 && "border-b min-[900px]:border-b-0",
            i === 1 && "min-[900px]:border-r",
            i === 3 && "border-r-0",
          )}
        >
          <p className="font-mono text-[11px] uppercase text-muted-foreground">{c.label}</p>
          <p className={cn("mt-1.5 mb-0.5 text-[26px] font-semibold tabular-nums", c.tone)}>
            {c.value}
          </p>
          <p className="text-[12.5px] text-muted-foreground">{c.sub}</p>
        </div>
      ))}
    </section>
  );
}
function Tick({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <Button
      variant="ghost"
      type="button"
      aria-label={label}
      title="Mark done"
      onClick={(e) => {
        e.stopPropagation();
        onClick();
      }}
      className="grid size-[22px] shrink-0 place-items-center rounded-full border-[1.5px] border-[var(--pipeline-tick)] bg-card p-0 text-transparent transition-colors hover:border-success hover:bg-[var(--pipeline-success-soft)] hover:text-success [&_svg]:size-3"
    >
      <Check className="size-3" strokeWidth={3} aria-hidden="true" />
    </Button>
  );
}
function PipelineCard({
  r,
  dragging,
  onOpen,
  onComplete,
  onDragStart,
  onDragEnd,
}: {
  r: Row;
  dragging: boolean;
  onOpen: () => void;
  onComplete: () => void;
  onDragStart: (e: DragEvent) => void;
  onDragEnd: () => void;
}) {
  const phase = phaseForStatus(r.status);
  const due = rowDue(r);
  const idle = idleDays(r, r.last_activity_at);
  const cold = rowCold(r);
  const next = nextText(r);
  return (
    <article
      draggable
      onDragStart={onDragStart}
      onDragEnd={onDragEnd}
      className={cn(
        "min-w-0 cursor-grab rounded-xl border border-border bg-card px-3 pt-3 pb-2.5 transition-[border-color,opacity] hover:border-[var(--pipeline-hover-border)] active:cursor-grabbing",
        cold && "border-[var(--pipeline-cold-border)] bg-[var(--pipeline-cold)]",
        dragging && "opacity-40",
      )}
    >
      <div className="flex items-start justify-between gap-2">
        <Button
          variant="ghost"
          type="button"
          onClick={onOpen}
          className="h-auto min-w-0 justify-start whitespace-normal p-0 text-left text-sm leading-snug font-semibold hover:bg-transparent hover:text-primary hover:underline hover:underline-offset-[3px]"
        >
          {r.business_name}
        </Button>
        <span
          className={cn(
            "shrink-0 rounded-md px-[7px] py-0.5 font-mono text-[11.5px] font-medium",
            scoreCls(r.opportunity_score),
          )}
          title="Opportunity score"
        >
          {r.opportunity_score ?? "—"}
        </span>
      </div>
      <p className="mt-0.5 mb-2.5 truncate text-[12.5px] text-muted-foreground">
        {r.recommended_service ?? r.top_opportunity ?? r.industry}
      </p>
      <div
        className={cn(
          "pipeline-next-row flex items-center gap-2 rounded-[9px] px-2 py-1.5",
          DUE_ROW[due],
        )}
      >
        <Tick label={`Mark done: ${next}`} onClick={onComplete} />
        <span
          className={cn(
            "min-w-0 flex-1 truncate text-[12.5px] font-medium",
            !r.next_action && "font-normal text-muted-foreground",
          )}
        >
          {next}
        </span>
        <span className={cn("shrink-0 font-mono text-[11px]", DUE_TEXT[due])}>
          {dueLabel(r.next_action ? r.next_action_due : null)}
        </span>
      </div>
      {r.has_draft && (
        <Link
          to="/outreach"
          className="mt-2 flex items-center gap-1.5 text-xs text-primary hover:underline"
        >
          <Sparkles className="size-3.5 shrink-0" aria-hidden="true" /> Draft ready in Outreach
          drafts
        </Link>
      )}
      <CourtBadge prospectId={r.id} />
      <div className="mt-2.5 flex flex-wrap items-center gap-1.5 font-mono text-[11px] text-muted-foreground">
        <span className={cn(!r.deal_value && "text-muted-foreground/90")}>
          {formatMoney(r.deal_value) ?? "No value"}
        </span>
        <span aria-hidden="true">·</span>
        <span className={cn(cold && "font-medium text-[var(--pipeline-cold-ink)]")}>
          {cold ? `Cold · ${idle}d idle` : `${daysInStage(r)}d in stage`}
        </span>
        {phase && phase.statuses.length > 1 && (
          <span className="ml-auto rounded-[5px] bg-secondary px-1.5 py-0.5 text-[10.5px] text-foreground/80">
            {r.status}
          </span>
        )}
      </div>
    </article>
  );
}
function DuePill({ r }: { r: Row }) {
  const due = rowDue(r);
  return (
    <span
      className={cn(
        "inline-flex rounded-md px-2 py-0.5 font-mono text-[11px] whitespace-nowrap",
        DUE_ROW[due],
        DUE_TEXT[due],
      )}
    >
      {dueLabel(r.next_action ? r.next_action_due : null)}
    </span>
  );
}
function NameButton({ r, onOpen }: { r: Row; onOpen: (id: string) => void }) {
  return (
    <Button
      variant="ghost"
      type="button"
      onClick={() => onOpen(r.id)}
      className="h-auto max-w-full justify-start whitespace-normal p-0 text-left font-semibold hover:bg-transparent hover:text-primary hover:underline hover:underline-offset-[3px]"
    >
      {r.business_name}
    </Button>
  );
}
function ListView({
  rows,
  onOpen,
  onComplete,
}: {
  rows: Row[];
  onOpen: (id: string) => void;
  onComplete: (id: string) => void;
}) {
  const cols =
    "grid grid-cols-[28px_minmax(200px,2fr)_140px_minmax(180px,2fr)_110px_90px_56px_110px] items-center gap-3.5 px-[18px] py-3";
  return (
    <div className="overflow-x-auto rounded-2xl border border-border bg-card">
      <div className="min-w-[1000px]">
        <div className={cn(cols, "font-mono text-[11px] uppercase text-muted-foreground")}>
          <span />
          <span>Prospect</span>
          <span>Stage</span>
          <span>Next step</span>
          <span>Due</span>
          <span>Value</span>
          <span>Score</span>
          <span>In stage</span>
        </div>
        {rows.map((r) => {
          const cold = rowCold(r);
          return (
            <div key={r.id} className={cn(cols, "border-t border-border text-sm")}>
              <Tick label={`Mark done: ${nextText(r)}`} onClick={() => onComplete(r.id)} />
              <div className="min-w-0">
                <NameButton r={r} onOpen={onOpen} />
                <p className="truncate text-[12.5px] text-muted-foreground">
                  {r.recommended_service ?? r.industry}
                </p>
              </div>
              <span className="text-muted-foreground">{r.status}</span>
              <span className="truncate">{nextText(r)}</span>
              <span>
                <DuePill r={r} />
              </span>
              <span className="font-mono text-[13px]">
                {formatMoney(r.deal_value) ?? <span className="text-muted-foreground">—</span>}
              </span>
              <span
                className={cn(
                  "w-fit rounded-md px-[7px] py-0.5 font-mono text-[11.5px]",
                  scoreCls(r.opportunity_score),
                )}
              >
                {r.opportunity_score ?? "—"}
              </span>
              <span
                className={cn(
                  "font-mono text-xs text-muted-foreground",
                  cold && "font-medium text-[var(--pipeline-cold-ink)]",
                )}
              >
                {cold ? `Cold · ${idleDays(r, r.last_activity_at)}d` : `${daysInStage(r)}d`}
              </span>
            </div>
          );
        })}
        {rows.length === 0 && (
          <p className="border-t border-border px-[18px] py-10 text-center text-sm text-muted-foreground">
            No prospects match.
          </p>
        )}
      </div>
    </div>
  );
}
function TodayView({
  rows,
  all,
  onOpen,
  onComplete,
}: {
  rows: Row[];
  all: Row[];
  onOpen: (id: string) => void;
  onComplete: (id: string) => void;
}) {
  const now = Date.now();
  const inDays = (r: Row) =>
    r.next_action_due ? Math.round((Date.parse(r.next_action_due) - now) / DAY) : null;
  const groups = [
    {
      title: "Overdue",
      desc: "Promised steps you missed",
      rows: rows.filter((r) => rowDue(r) === "overdue"),
    },
    {
      title: "Due today",
      desc: "Do these before you prospect",
      rows: rows.filter((r) => rowDue(r) === "today"),
    },
    {
      title: "Going cold",
      desc: "Idle too long for their stage",
      rows: rows.filter((r) => rowCold(r) && !["overdue", "today"].includes(rowDue(r))),
    },
    {
      title: "Coming up",
      desc: "Next 7 days",
      rows: rows.filter((r) => rowDue(r) === "upcoming" && !rowCold(r) && (inDays(r) ?? 99) <= 7),
    },
  ].filter((g) => g.rows.length);
  const open = all.filter((r) => !isClosed(r.status));
  const counts = PIPELINE_PHASES.map((p) => ({
    p,
    n: open.filter((r) => phaseForStatus(r.status)?.key === p.key).length,
  }));
  const max = Math.max(1, ...counts.map((c) => c.n));
  const rate = winRate(all);
  return (
    <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_320px]">
      <div className="grid min-w-0 gap-4">
        {groups.map((g) => (
          <section key={g.title} className="rounded-2xl border border-border bg-card">
            <h2 className="flex flex-wrap items-baseline gap-2 px-[18px] py-3.5 text-[13px] font-semibold">
              {g.title}{" "}
              <span className="font-mono text-xs font-normal text-muted-foreground">
                {g.rows.length}
              </span>
              <span className="ml-auto text-xs font-normal text-muted-foreground">{g.desc}</span>
            </h2>
            {g.rows.map((r) => (
              <div
                key={r.id}
                className="pipeline-today-row grid grid-cols-[28px_minmax(0,1fr)_auto_auto] items-center gap-3 border-t border-border px-[18px] py-3"
              >
                <Tick label={`Mark done: ${nextText(r)}`} onClick={() => onComplete(r.id)} />
                <div className="min-w-0">
                  <NameButton r={r} onOpen={onOpen} />
                  <p className="mt-0.5 truncate text-[12.5px] text-muted-foreground">
                    {nextText(r)} · {r.status}
                  </p>
                </div>
                <span className="font-mono text-xs text-muted-foreground">
                  {formatMoney(r.deal_value) ?? ""}
                </span>
                <DuePill r={r} />
              </div>
            ))}
          </section>
        ))}
        {groups.length === 0 && (
          <div className="rounded-2xl border border-border bg-card p-10 text-center text-muted-foreground">
            All caught up. Nothing due today.
          </div>
        )}
      </div>
      <aside
        className="rounded-2xl border border-border bg-card p-[18px]"
        aria-label="Where deals are"
      >
        <h2 className="text-sm font-semibold">Where deals are</h2>
        <p className="text-[12.5px] text-muted-foreground">Open prospects by stage</p>
        <div className="mt-3.5 grid gap-2.5">
          {counts.map(({ p, n }) => (
            <div
              key={p.key}
              className="grid grid-cols-[110px_minmax(0,1fr)_28px] items-center gap-2.5 text-[12.5px]"
            >
              <span>{p.label}</span>
              <div className="h-2 overflow-hidden rounded-full bg-[var(--pipeline-track)]">
                <div
                  className="h-2 rounded-full bg-data"
                  style={{ width: `${Math.round((n / max) * 100)}%` }}
                />
              </div>
              <span className="text-right font-mono text-muted-foreground">{n}</span>
            </div>
          ))}
        </div>
        <p className="mt-4 text-[12.5px] text-muted-foreground">
          Win rate: {rate == null ? "— (no closed deals yet)" : `${rate}%`}
        </p>
      </aside>
    </div>
  );
}
function ClosedList({
  rows,
  onOpen,
  onReopen,
}: {
  rows: Row[];
  onOpen: (id: string) => void;
  onReopen: (id: string) => void;
}) {
  return (
    <section aria-label="Closed deals" className="mt-4 rounded-2xl border border-border bg-card">
      <h2 className="flex flex-wrap items-baseline gap-2 px-[18px] py-3.5 text-[13px] font-semibold">
        Closed{" "}
        <span className="font-mono text-xs font-normal text-muted-foreground">{rows.length}</span>
        <span className="ml-auto text-xs font-normal text-muted-foreground">
          Won and lost deals leave the board but are never deleted
        </span>
      </h2>
      {rows.map((r) => (
        <div
          key={r.id}
          className="pipeline-closed-row grid grid-cols-[minmax(0,2fr)_80px_minmax(0,2fr)_auto] items-center gap-3.5 border-t border-border px-[18px] py-3 text-sm"
        >
          <NameButton r={r} onOpen={onOpen} />
          <span
            className={cn(
              "w-fit rounded-md px-2 py-0.5 font-mono text-[11px]",
              r.status === "Won"
                ? "bg-[var(--pipeline-success-soft)] text-success"
                : "bg-[var(--pipeline-overdue)] text-destructive",
            )}
          >
            {r.status}
          </span>
          <span className="truncate text-muted-foreground">
            {r.status === "Won"
              ? (formatMoney(r.deal_value) ?? "No value set")
              : (r.outcome_reason ?? "—")}
          </span>
          <Button variant="outline" size="sm" onClick={() => onReopen(r.id)}>
            Reopen
          </Button>
        </div>
      ))}
      {rows.length === 0 && (
        <p className="border-t border-border px-[18px] py-4 text-sm text-muted-foreground">
          Nothing closed yet. Drag a card onto Won or Lost, or use the buttons in the side panel.
        </p>
      )}
    </section>
  );
}
function DetailSheet({
  row,
  onClose,
  onMove,
  onComplete,
  onWon,
  onLost,
  patchLocal,
  refresh,
}: {
  row: Row | null;
  onClose: () => void;
  onMove: (id: string, phase: PipelinePhase) => void;
  onComplete: (id: string) => void;
  onWon: (id: string) => void;
  onLost: (id: string) => void;
  patchLocal: (id: string, patch: Partial<Row>) => void;
  refresh: () => void;
}) {
  const { scope } = useAccountScope();
  const [next, setNext] = useState("");
  const [value, setValue] = useState("");
  const rowId = row?.id;
  const rowNext = row?.next_action;
  const rowValue = row?.deal_value;
  useEffect(() => {
    setNext(rowNext ?? "");
    setValue(rowValue == null ? "" : String(rowValue));
  }, [rowId, rowNext, rowValue]);
  const phase = row ? phaseForStatus(row.status) : null;
  const cur = phase ? PIPELINE_PHASES.indexOf(phase) : -1;
  async function saveNext(patch: Record<string, string | null>) {
    if (!row) return;
    patchLocal(row.id, patch as Partial<Row>);
    try {
      await updateProspect({ data: { id: row.id, patch, scope } });
    } catch {
      toast.error("Could not save the next step");
    }
    refresh();
  }
  async function saveValue() {
    if (!row) return;
    const num = value.trim() === "" ? null : Math.max(0, Number(value));
    if (num != null && !Number.isFinite(num)) return;
    if (num === (row.deal_value ?? null)) return;
    patchLocal(row.id, { deal_value: num });
    try {
      await saveDeal({
        data: {
          prospectId: row.id,
          scope,
          title: row.recommended_service ?? `${row.business_name} deal`,
          value: num,
          currency: "USD",
        },
      });
    } catch {
      toast.error("Could not save the deal value");
    }
    refresh();
  }
  const presets = [
    ["Today", 0],
    ["Tomorrow", 1],
    ["In 3 days", 3],
    ["Next week", 7],
  ] as const;
  const dueDate = row?.next_action_due ? new Date(row.next_action_due) : null;
  return (
    <Sheet open={!!row} onOpenChange={(o) => !o && onClose()}>
      <SheetContent
        side="right"
        className="app-theme pipeline-panel flex w-full flex-col gap-[22px] overflow-y-auto p-6 text-foreground sm:max-w-[440px] max-[899px]:max-w-none"
      >
        {row && (
          <>
            <SheetHeader className="space-y-1 p-0 pr-5 text-left">
              <p className="font-mono text-[11px] uppercase text-muted-foreground">
                {phase
                  ? `${phase.label}${phase.statuses.length > 1 ? ` · ${row.status}` : ""} · ${daysInStage(row)}d in stage`
                  : row.status}
              </p>
              <SheetTitle className="text-xl leading-tight font-semibold">
                {row.business_name}
              </SheetTitle>
              <SheetDescription className="text-[13px]">
                {row.recommended_service ?? row.industry} · score {row.opportunity_score ?? "—"}
              </SheetDescription>
            </SheetHeader>
            <CourtBadge prospectId={row.id} />
            {phase && (
              <div>
                <p className="mb-2 font-mono text-[11px] uppercase text-muted-foreground">Stage</p>
                <div className="grid grid-cols-5 gap-1">
                  {PIPELINE_PHASES.map((p, i) => (
                    <Button
                      key={p.key}
                      variant="ghost"
                      type="button"
                      aria-pressed={i === cur}
                      onClick={() => onMove(row.id, p)}
                      className={cn(
                        "h-auto min-h-10 justify-start whitespace-normal rounded-none border-t-[3px] border-[var(--pipeline-step-border)] px-0.5 pt-2 pb-1 text-left text-[11.5px] leading-tight text-muted-foreground hover:bg-transparent hover:text-foreground",
                        i < cur && "border-[var(--pipeline-step-done)] text-foreground/80",
                        i === cur && "border-primary font-semibold text-primary",
                      )}
                    >
                      {p.label}
                    </Button>
                  ))}
                </div>
              </div>
            )}
            {phase && (
              <div>
                <p className="mb-2 font-mono text-[11px] uppercase text-muted-foreground">
                  Next step
                </p>
                <div className="rounded-xl border border-border p-3">
                  <div className="flex items-center gap-2.5">
                    <Tick label="Mark next step done" onClick={() => onComplete(row.id)} />
                    <Input
                      aria-label="Next step"
                      value={next}
                      placeholder={nextAction(row)}
                      onChange={(e) => setNext(e.target.value)}
                      onBlur={() => {
                        if (next.trim() !== (row.next_action ?? ""))
                          void saveNext({ next_action: next.trim() || null });
                      }}
                    />
                  </div>
                  <div className="mt-2.5 flex flex-wrap gap-1.5" aria-label="Due">
                    {presets.map(([label, d]) => (
                      <Button
                        key={label}
                        variant="outline"
                        type="button"
                        onClick={() =>
                          void saveNext({
                            next_action: row.next_action ?? (next.trim() || nextAction(row)),
                            next_action_due: dayIso(d),
                          })
                        }
                        className="min-h-[34px] rounded-lg border border-border bg-card px-2.5 text-[12.5px] text-foreground/80 hover:border-foreground/20"
                      >
                        {label}
                      </Button>
                    ))}
                    <input
                      type="date"
                      aria-label="Pick a due date"
                      value={dueDate ? dueDate.toISOString().slice(0, 10) : ""}
                      onChange={(e) => {
                        if (e.target.value)
                          void saveNext({
                            next_action: row.next_action ?? (next.trim() || nextAction(row)),
                            next_action_due: new Date(`${e.target.value}T00:00:00`).toISOString(),
                          });
                      }}
                      className="min-h-[34px] min-w-0 rounded-lg border border-border bg-card px-2 text-[12.5px] text-foreground/80"
                    />
                  </div>
                  <p className="mt-2.5 text-[12.5px] text-muted-foreground">
                    Due: <DuePill r={row} /> · Rover plans the next follow-up when you tick this
                    off.
                  </p>
                </div>
              </div>
            )}
            {row.has_draft && (
              <div className="flex items-start gap-2.5 rounded-xl border border-[var(--pipeline-draft-border)] bg-[var(--pipeline-draft)] p-3 text-[13px] text-primary">
                <Sparkles className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
                <div>
                  <strong className="font-semibold">Rover</strong> · Draft ready for this prospect.{" "}
                  <Link to="/outreach" className="underline underline-offset-2">
                    Open drafts
                  </Link>
                </div>
              </div>
            )}
            <div>
              <label
                htmlFor="deal-value"
                className="mb-2 block font-mono text-[11px] uppercase text-muted-foreground"
              >
                Deal value (USD)
              </label>
              <div className="relative">
                <span
                  className="absolute top-1/2 left-3 -translate-y-1/2 text-muted-foreground"
                  aria-hidden="true"
                >
                  $
                </span>
                <Input
                  id="deal-value"
                  type="number"
                  min={0}
                  step={50}
                  placeholder="Add a value"
                  className="pl-6"
                  value={value}
                  onChange={(e) => setValue(e.target.value)}
                  onBlur={saveValue}
                />
              </div>
              {phase && (
                <p className="mt-2 text-[12.5px] text-muted-foreground">
                  Win chance at this stage {Math.round(phase.winChance * 100)}% · weighted{" "}
                  {formatMoney(weightedValue(row.deal_value, row.status)) ?? "$0"}
                </p>
              )}
            </div>
            <div>
              <p className="mb-2 font-mono text-[11px] uppercase text-muted-foreground">Contact</p>
              {row.contact_name ? (
                <p className="text-[13.5px]">
                  {row.contact_name}
                  {row.contact_title ? ` · ${row.contact_title}` : ""}
                  {row.contact_channel ? (
                    <span className="text-muted-foreground"> · {row.contact_channel}</span>
                  ) : null}
                </p>
              ) : (
                <p className="text-[13.5px] text-muted-foreground">
                  No contact yet.{" "}
                  <Link to="/leads" className="text-primary underline underline-offset-2">
                    Find one in Discover
                  </Link>
                </p>
              )}
            </div>
            <div>
              <p className="mb-2 font-mono text-[11px] uppercase text-muted-foreground">Activity</p>
              {row.recent_activities.length ? (
                <ul className="grid gap-2.5">
                  {row.recent_activities.map((a, i) => (
                    <li
                      key={i}
                      className="grid grid-cols-[10px_minmax(0,1fr)_auto] items-baseline gap-2.5 text-[13px]"
                    >
                      <span className="size-[7px] self-center rounded-full bg-[var(--pipeline-tick)]" />
                      <span>{a.detail ?? a.kind}</span>
                      <span className="font-mono text-[11px] text-muted-foreground">
                        {ago(a.created_at)}
                      </span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-[13px] text-muted-foreground">No activity logged yet.</p>
              )}
            </div>
            <div className="mt-auto flex flex-wrap gap-2 border-t border-border pt-4">
              {!isClosed(row.status) && (
                <>
                  <Button
                    variant="outline"
                    className="border-[var(--pipeline-lost-border)] text-destructive hover:bg-[var(--pipeline-overdue)] hover:text-destructive"
                    onClick={() => onLost(row.id)}
                  >
                    Mark lost
                  </Button>
                  <Button
                    variant="outline"
                    className="border-[var(--pipeline-won-border)] text-success hover:bg-[var(--pipeline-success-soft)] hover:text-success"
                    onClick={() => onWon(row.id)}
                  >
                    Mark won
                  </Button>
                </>
              )}
              <Button asChild variant="outline" className="ml-auto">
                <Link to="/prospects/$id" params={{ id: row.id }}>
                  Full profile
                </Link>
              </Button>
            </div>
          </>
        )}
      </SheetContent>
    </Sheet>
  );
}
function LostDialog({
  row,
  nurture,
  onCancel,
  onNurture,
  onConfirm,
}: {
  row: Row | null;
  nurture: boolean;
  onCancel: () => void;
  onNurture: (id: string) => void;
  onConfirm: (id: string, reason: string) => void;
}) {
  const [reason, setReason] = useState<string>("No response");
  const rowId = row?.id;
  useEffect(() => {
    if (rowId) setReason("No response");
  }, [rowId]);
  return (
    <Dialog open={!!row} onOpenChange={(o) => !o && onCancel()}>
      <DialogContent className="app-theme pipeline-dialog text-foreground sm:max-w-[440px]">
        <DialogHeader>
          <DialogTitle>
            {nurture ? "No reply after 4 touches" : `Mark ${row?.business_name ?? ""} as lost?`}
          </DialogTitle>
          <DialogDescription>
            {nurture
              ? `Close ${row?.business_name ?? "this prospect"} as lost, or keep it warm with a check-in in 30 days.`
              : "A reason helps Rover learn which leads and pitches work. You can reopen it any time."}
          </DialogDescription>
        </DialogHeader>
        <div className="my-2 flex flex-wrap gap-2">
          {LOST_REASONS.map((r) => (
            <Button
              key={r}
              variant="outline"
              type="button"
              aria-pressed={reason === r}
              onClick={() => setReason(r)}
              className={cn(
                "min-h-9 rounded-full border border-border bg-card px-3 text-[13px] text-foreground/80",
                reason === r &&
                  "border-foreground bg-foreground text-card hover:bg-foreground hover:text-card",
              )}
            >
              {r}
            </Button>
          ))}
        </div>
        <DialogFooter className="gap-2">
          <Button variant="outline" onClick={onCancel}>
            Cancel
          </Button>
          {nurture && row && (
            <Button variant="outline" onClick={() => onNurture(row.id)}>
              Nurture 30 days
            </Button>
          )}
          <Button onClick={() => row && onConfirm(row.id, reason)}>Mark lost</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
