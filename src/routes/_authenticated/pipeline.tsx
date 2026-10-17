import { createFileRoute, Link } from "@tanstack/react-router";
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Star } from "lucide-react";
import { toast } from "sonner";
import { AppShell } from "@/components/app-shell";
import { ScoreBadge } from "@/components/data-bits";
import { LockedPage, usePlan } from "@/components/plan-gate";
import { listProspects, updateProspect } from "@/lib/prospects.functions";
import { STATUSES } from "@/lib/prospectiq";
import { nextAction } from "@/lib/next-action";
import { stageStats } from "@/lib/crm";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import { z } from "zod";

export const Route = createFileRoute("/_authenticated/pipeline")({
  validateSearch: z.object({ workspace: z.string().uuid().optional() }),
  head: () => ({
    meta: [
      { title: "Lead Pipeline — Rover" },
      { name: "description", content: "Move prospects from first look to won deal on one board." },
      { name: "robots", content: "noindex" },
      { property: "og:title", content: "Lead Pipeline — Rover" },
      { property: "og:description", content: "Move prospects from first look to won deal on one board." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: PipelinePage,
});

function PipelinePage() {
  const { can, loading } = usePlan();
  const { workspace } = Route.useSearch();
  return (
    <AppShell title="Clients / Pipeline" subtitle={workspace ? "Client workspace pipeline" : "Move prospects through your sales process"}>
      {loading ? (
        <Skeleton className="h-96 w-full" />
      ) : can("pipeline") ? (
        <Board {...(workspace ? { workspace } : {})} />
      ) : (
        <LockedPage
          feature="pipeline"
          description="See every prospect on a board by stage — from new, to contacted, to won — and drag them forward as conversations progress."
        />
      )}
    </AppShell>
  );
}

function Board({ workspace }: { workspace?: string }) {
  const queryClient = useQueryClient();
  const { data, isLoading } = useQuery({ queryKey: ["prospects"], queryFn: () => listProspects() });
  const [dragId, setDragId] = useState<string | null>(null);
  const [over, setOver] = useState<string | null>(null);

  async function move(id: string, status: string) {
    queryClient.setQueryData(["prospects"], (old: typeof data) =>
      old?.map((p) => (p.id === id ? { ...p, status } : p)),
    );
    try {
      await updateProspect({ data: { id, patch: { status } } });
    } catch {
      toast.error("We couldn't move that prospect");
    }
    queryClient.invalidateQueries({ queryKey: ["prospects"] });
  }

  if (isLoading) return <Skeleton className="h-96 w-full" />;
  const boardData = workspace ? (data ?? []).filter((p) => p.workspace_id === workspace) : (data ?? []);

  const stats = stageStats(boardData);
  return (
    <>
    <div className="mb-4 grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-8" aria-label="Stage analytics">
      {stats.map((s) => (
        <div key={s.stage} className="surface p-2.5">
          <p className="truncate text-[11px] font-medium text-muted-foreground uppercase">{s.stage}</p>
          <p className="text-lg font-semibold tabular-nums">{s.count}</p>
          <p className="text-[11px] text-muted-foreground">{s.conversion == null ? "—" : `${s.conversion}% move on`}{s.avgDays != null ? ` · ${s.avgDays}d avg` : ""}</p>
        </div>
      ))}
    </div>
    <div className="-mx-4 overflow-x-auto px-4 pb-4 sm:-mx-6 sm:px-6">
      <div className="flex min-w-max gap-3">
        {STATUSES.map((stage) => {
          const items = boardData.filter((p) => p.status === stage);
          return (
            <div
              key={stage}
              onDragOver={(e) => {
                e.preventDefault();
                setOver(stage);
              }}
              onDragLeave={() => setOver(null)}
              onDrop={() => {
                if (dragId) move(dragId, stage);
                setDragId(null);
                setOver(null);
              }}
              className={cn(
                   "flex w-60 shrink-0 flex-col rounded-lg border border-border bg-secondary/40 p-2 transition-colors",
                over === stage && "border-primary bg-accent/60",
              )}
            >
              <div className="flex items-center justify-between px-2 py-1.5">
                <h2 className="text-xs font-semibold tracking-wide uppercase">{stage}</h2>
                <span className="text-xs text-muted-foreground tabular-nums">{items.length}</span>
              </div>
              <div className="mt-1 flex min-h-24 flex-col gap-2">
                {items.map((p) => (
                  <article
                    key={p.id}
                    draggable
                    onDragStart={() => setDragId(p.id)}
                    className="surface cursor-grab p-3 active:cursor-grabbing"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <Link
                        to="/prospects/$id"
                        params={{ id: p.id }}
                        className="text-sm font-medium hover:underline"
                      >
                        {p.business_name}
                      </Link>
                      {p.starred && <Star className="size-3.5 shrink-0 fill-warning text-warning" />}
                    </div>
                    <p className="mt-1 truncate text-xs text-muted-foreground">
                       {p.recommended_service ?? p.top_opportunity ?? p.industry}
                    </p>
                     <p className="mt-2 text-xs text-primary">Next: {p.next_action ?? nextAction(p)}</p>
                     {(p.owner_label || p.next_action_due) && <p className="mt-1 text-xs text-muted-foreground">{[p.owner_label, p.next_action_due && `due ${p.next_action_due.slice(0, 10)}`].filter(Boolean).join(" · ")}</p>}
                     <div className="mt-2 flex items-center justify-between">
                      <ScoreBadge score={p.opportunity_score} />
                    </div>
                  </article>
                ))}
              </div>
            </div>
          );
        })}
      </div>
    </div>
    </>
  );
}
