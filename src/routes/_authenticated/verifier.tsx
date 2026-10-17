import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { formatDistanceToNow } from "date-fns";
import { ArrowUpRight, ShieldCheck, CircleAlert, RefreshCw } from "lucide-react";
import { AppShell } from "@/components/app-shell";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { listPendingDecisions } from "@/lib/agents.functions";

export const Route = createFileRoute("/_authenticated/verifier")({
  head: () => ({ meta: [
    { title: "Verifier court — Rover" },
    { name: "description", content: "Review pending Rover Team outputs and evidence in their prospect mission." },
    { name: "robots", content: "noindex" },
    { property: "og:title", content: "Verifier court — Rover" },
    { property: "og:description", content: "Your pending Rover Team decisions and source-linked reviews." },
    { property: "og:type", content: "website" },
    { name: "twitter:card", content: "summary" },
  ] }),
  component: VerifierCourt,
});

function VerifierCourt() {
  const { data, isPending, isError, refetch } = useQuery({ queryKey: ["pending-decisions"], queryFn: () => listPendingDecisions() });
  return <AppShell title="Verifier court" subtitle="Rover Team outputs awaiting your decision" actions={<Button variant="outline" size="icon" aria-label="Refresh reviews" onClick={() => refetch()}><RefreshCw className="size-4" /></Button>}>
    <div className="mb-6 flex items-center justify-between border-b border-border pb-4">
      <span className="shell-label text-muted-foreground">Pending reviews</span>
      <span className="text-sm tabular-nums text-muted-foreground">{data?.length ?? "—"}</span>
    </div>
    {isPending ? <div className="space-y-3">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-24 w-full rounded-2xl" />)}</div> : isError ? <div className="flex items-center gap-3 text-destructive"><CircleAlert className="size-5" /><p>Reviews could not be loaded.</p><Button variant="outline" onClick={() => refetch()}>Try again</Button></div> : data?.length ? <div className="space-y-3">{data.map((item) => <article key={item.id} className="surface grid grid-cols-[minmax(0,1fr)_auto] items-center gap-4 p-5"><div className="min-w-0"><p className="shell-label mb-2 text-warning">Needs your decision</p><h2 className="break-words text-base font-semibold">{item.title}</h2><p className="mt-1 text-sm text-muted-foreground">{item.prospect} · {formatDistanceToNow(new Date(item.created_at), { addSuffix: true })}</p></div><Button asChild variant="outline" size="icon"><Link to="/prospects/$id/agents/$missionId" params={{ id: item.prospect_id, missionId: item.mission_id }} aria-label={`Review ${item.title}`}><ArrowUpRight className="size-4" /></Link></Button></article>)}</div> : <div className="flex flex-col items-center py-20 text-center"><span className="mb-4 grid size-12 place-items-center rounded-full bg-accent text-primary"><ShieldCheck className="size-6" /></span><h2 className="text-lg font-semibold">No pending reviews</h2><p className="mt-2 text-sm text-muted-foreground">No Rover Team outputs are waiting for approval.</p><Button asChild variant="outline" className="mt-6"><Link to="/prospects">Open workspace<ArrowUpRight className="size-4" /></Link></Button></div>}
  </AppShell>;
}