import { useState } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { Activity, ArrowUp, Plus, Radar, Sparkles, Target, TrendingUp, Users, ArrowRight, Clock3 } from "lucide-react";
import { formatDistanceToNow } from "date-fns";
import { AppShell, useMyContext } from "@/components/app-shell";
import { EmptyState, ScoreBadge, Stat, StatusBadge } from "@/components/data-bits";
import { listProspects } from "@/lib/prospects.functions";
import { listActionCenter } from "@/lib/workflow.functions";
import { listPendingDecisions } from "@/lib/agents.functions";
import { nextAction } from "@/lib/next-action";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { WorkDeskQueue } from "@/components/work-desk";

export const Route = createFileRoute("/_authenticated/dashboard")({
  head: () => ({
    meta: [
      { title: "Overview — Rover" },
      { name: "description", content: "Your prospecting overview, opportunities and recent activity." },
      { name: "robots", content: "noindex" },
      { property: "og:title", content: "Overview — Rover" },
      { property: "og:description", content: "Your prospecting overview and recent activity." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: Dashboard,
});

function greeting() {
  const h = new Date().getHours();
  if (h < 12) return "Good morning";
  if (h < 18) return "Good afternoon";
  return "Good evening";
}

function Dashboard() {
  const { data: me } = useMyContext();
  const { data: prospects, isLoading } = useQuery({
    queryKey: ["prospects"],
    queryFn: () => listProspects(),
  });
  const { data: followUps } = useQuery({ queryKey: ["action-center"], queryFn: () => listActionCenter() });
  const { data: decisions } = useQuery({ queryKey: ["pending-decisions"], queryFn: () => listPendingDecisions() });

  const rows = prospects ?? [];
  const analyzed = rows.filter((p) => p.opportunity_score != null);
  const high = analyzed.filter((p) => (p.opportunity_score ?? 0) >= 80).length;
  const medium = analyzed.filter(
    (p) => (p.opportunity_score ?? 0) >= 60 && (p.opportunity_score ?? 0) < 80,
  ).length;
  const low = analyzed.length - high - medium;
  const outreachReady = rows.filter(
    (p) => p.opportunity_score != null && ["New", "Reviewed", "Ready to Contact"].includes(p.status),
  ).length;
  const due = (followUps ?? []).filter((a) => a.due_at && new Date(a.due_at).getTime() <= Date.now() && !["Won", "Lost"].includes(a.prospects?.status ?? ""));
  const needsReview = rows.filter((p) => p.opportunity_score == null).length;
  const contacted = rows.filter((p) => ["Contacted", "Replied", "Meeting Booked", "Qualified", "Won"].includes(p.status)).length;
  const replies = rows.filter((p) => ["Replied", "Meeting Booked", "Qualified", "Won"].includes(p.status)).length;

  const firstName = (me?.profile?.full_name ?? "").split(" ")[0];

  return (
    <AppShell
      title={`${greeting()}${firstName ? `, ${firstName}` : ""}`}
      subtitle="Here's what's happening with your prospecting."
      actions={
        <Button asChild size="sm">
           <Link to="/prospects/new">
             <Plus className="size-4" /> Add prospect
          </Link>
        </Button>
      }
    >
      <FindLeadsBar />
      <WorkDeskQueue />

       <section className="mt-5 border-b border-border pb-5"><div className="flex flex-wrap items-center justify-between gap-3"><div><p className="text-xs font-semibold uppercase text-primary">Action center</p><h2 className="mt-1 text-xl font-semibold">What should I do next?</h2><p className="mt-1 text-sm text-muted-foreground">{due.length ? `${due.length} follow-up${due.length === 1 ? " is" : "s are"} due.` : outreachReady ? `${outreachReady} prospects are ready for outreach.` : needsReview ? `${needsReview} prospects need research.` : "You're all caught up. Find your next prospect."}</p></div><Button asChild size="sm">{due.length || outreachReady || needsReview ? <Link to="/prospects">Review prospects<ArrowRight className="size-4" /></Link> : <Link to="/leads" search={{}}>Discover leads<ArrowRight className="size-4" /></Link>}</Button></div>
         <div className="mt-4 grid gap-3 sm:grid-cols-3"><div className={`border-l-2 ${due.length ? "border-warning" : "border-border"} bg-secondary/40 p-3 text-sm`}><span className="text-muted-foreground">Follow-ups due</span><strong className="ml-2 tabular-nums">{due.length}</strong></div><div className="border-l-2 border-primary bg-secondary/40 p-3 text-sm"><span className="text-muted-foreground">Need research</span><strong className="ml-2 tabular-nums">{needsReview}</strong></div><div className="border-l-2 border-success bg-secondary/40 p-3 text-sm"><span className="text-muted-foreground">Ready to contact</span><strong className="ml-2 tabular-nums">{outreachReady}</strong></div></div>
         {due.slice(0, 3).map((a) => <Link key={a.id} to="/prospects/$id" params={{ id: a.prospect_id }} className="mt-2 flex items-center gap-2 text-sm text-primary hover:underline"><Clock3 className="size-4" /> {a.prospects?.business_name ?? "Prospect"} · Follow up {a.due_at ? formatDistanceToNow(new Date(a.due_at), { addSuffix: true }) : "now"}</Link>)}
       </section>

      <section className="mt-5 border-b border-border pb-5">
        <p className="text-xs font-semibold uppercase text-primary">Needs your decision</p>
        {decisions?.length ? (
          <ul className="mt-2 space-y-1.5">
            {decisions.map((d) => (
              <li key={d.id}>
                <Link to="/prospects/$id/agents/$missionId" params={{ id: d.prospect_id, missionId: d.mission_id }} className="flex items-center gap-2 text-sm hover:underline">
                  <Sparkles className="size-4 text-primary" /> <span className="font-medium">{d.title}</span>
                  <span className="text-muted-foreground">· {d.prospect} · {formatDistanceToNow(new Date(d.created_at), { addSuffix: true })}</span>
                </Link>
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-1 text-sm text-muted-foreground">No Rover Team outputs are waiting for approval.</p>
        )}
      </section>

      <div className="mt-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Stat
          label="Total Prospects"
          value={rows.length}
          hint="in your database"
          icon={<Users className="size-4" />}
        />
        <Stat
          label="High Opportunities"
          value={high}
          hint="scoring 80 or above"
          icon={<TrendingUp className="size-4" />}
        />
        <Stat
          label="Audits Completed"
          value={analyzed.length}
          hint="AI reports generated"
          icon={<Sparkles className="size-4" />}
        />
        <Stat
           label="Prospects contacted"
           value={contacted}
           hint={`${replies} with replies or progressed`}
          icon={<Target className="size-4" />}
        />
      </div>

      <div className="mt-6 grid gap-5 lg:grid-cols-3">
        <div className="surface p-6 lg:col-span-2">
           <h2 className="text-base font-semibold">Opportunity overview</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            How your analyzed prospects are distributed.
          </p>
          <div className="mt-6 space-y-4">
            <Bar label="High Opportunity" value={high} total={analyzed.length} tone="bg-success" />
            <Bar label="Medium Opportunity" value={medium} total={analyzed.length} tone="bg-data" />
            <Bar label="Low Opportunity" value={low} total={analyzed.length} tone="bg-muted-foreground/40" />
          </div>
        </div>

        <div className="surface p-6">
          <h2 className="text-base font-semibold">Recent activity</h2>
          <ul className="mt-4 space-y-4">
            {rows.slice(0, 5).map((p) => (
              <li key={p.id} className="flex gap-3">
                <span className="mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-full bg-accent text-accent-foreground">
                  <Activity className="size-3.5" aria-hidden />
                </span>
                <span className="min-w-0">
                  <Link
                    to="/prospects/$id"
                    params={{ id: p.id }}
                    className="block truncate text-sm font-medium hover:underline"
                  >
                    {p.business_name}
                  </Link>
                  <span className="block text-xs text-muted-foreground">
                     {nextAction(p)} ·{" "}
                    {formatDistanceToNow(new Date(p.created_at), { addSuffix: true })}
                  </span>
                </span>
              </li>
            ))}
            {rows.length === 0 && (
              <li className="text-sm text-muted-foreground">Nothing here yet.</li>
            )}
          </ul>
        </div>
      </div>

      <div className="mt-6">
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-base font-semibold">Recent prospects</h2>
          <Button asChild variant="ghost" size="sm">
            <Link to="/prospects">View all</Link>
          </Button>
        </div>

        {isLoading ? (
          <div className="surface space-y-3 p-5">
            {[0, 1, 2].map((i) => (
              <Skeleton key={i} className="h-10 w-full" />
            ))}
          </div>
        ) : rows.length === 0 ? (
          <EmptyState
            icon={<Users className="size-5" />}
            title="No prospects yet"
            body="Analyze your first business to discover potential opportunities."
            action={
              <Button asChild>
                <Link to="/prospects/new">Analyze Prospect</Link>
              </Button>
            }
          />
        ) : (
          <div className="surface overflow-x-auto">
            <table className="w-full min-w-[720px] text-sm">
              <thead>
                <tr className="border-b border-border text-left text-xs text-muted-foreground">
                  <th className="px-5 py-3 font-medium">Business</th>
                  <th className="px-5 py-3 font-medium">Industry</th>
                  <th className="px-5 py-3 font-medium">Location</th>
                  <th className="px-5 py-3 font-medium">Opportunity</th>
                  <th className="px-5 py-3 font-medium">Recommended</th>
                  <th className="px-5 py-3 font-medium">Status</th>
                  <th className="px-5 py-3 font-medium">Added</th>
                </tr>
              </thead>
              <tbody>
                {rows.slice(0, 6).map((p) => (
                  <tr key={p.id} className="border-b border-border last:border-0 hover:bg-secondary/60">
                    <td className="px-5 py-3 font-medium">
                      <Link to="/prospects/$id" params={{ id: p.id }} className="hover:underline">
                        {p.business_name}
                      </Link>
                    </td>
                    <td className="px-5 py-3 text-muted-foreground">{p.industry}</td>
                    <td className="px-5 py-3 text-muted-foreground">
                      {[p.city, p.country].filter(Boolean).join(", ") || "—"}
                    </td>
                    <td className="px-5 py-3">
                      <ScoreBadge score={p.opportunity_score} />
                    </td>
                    <td className="px-5 py-3 text-muted-foreground">
                      {p.recommended_service ?? "—"}
                    </td>
                    <td className="px-5 py-3">
                      <StatusBadge status={p.status} />
                    </td>
                    <td className="px-5 py-3 whitespace-nowrap text-muted-foreground">
                      {formatDistanceToNow(new Date(p.created_at), { addSuffix: true })}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </AppShell>
  );
}

function FindLeadsBar() {
  const [value, setValue] = useState("");
  const navigate = useNavigate();

  function go() {
    const q = value.trim();
    if (!q) return;
    navigate({ to: "/leads", search: { q } });
  }

  return (
    <div className="surface overflow-hidden p-5 md:p-6">
      <div className="flex items-center gap-2.5">
        <span className="flex size-8 items-center justify-center rounded-full bg-accent">
          <Radar className="size-4 text-primary" aria-hidden />
        </span>
        <h2 className="text-base font-semibold">Find leads</h2>
      </div>
      <p className="mt-1 text-sm text-muted-foreground">
        Tell Rover who you're after — industry, company size, location and roles.
      </p>
      <form
        className="mt-4 flex items-center gap-2 rounded-xl border bg-background p-2 transition-shadow focus-within:ring-2 focus-within:ring-ring"
        onSubmit={(e) => {
          e.preventDefault();
          go();
        }}
      >
        <Input
          value={value}
          onChange={(e) => setValue(e.target.value)}
          placeholder="e.g. Gym owners in Manchester with under 50 staff"
          className="h-9 border-0 shadow-none focus-visible:ring-0"
          aria-label="Describe your ideal leads"
        />
        <Button type="submit" size="icon" disabled={!value.trim()} aria-label="Find leads">
          <ArrowUp className="size-4" />
        </Button>
      </form>
    </div>
  );
}

function Bar({
  label,
  value,
  total,
  tone,
}: {
  label: string;
  value: number;
  total: number;
  tone: string;
}) {
  const pct = total ? Math.round((value / total) * 100) : 0;
  return (
    <div>
      <div className="flex items-center justify-between text-sm">
        <span className="font-medium">{label}</span>
        <span className="tabular-nums text-muted-foreground">{value}</span>
      </div>
      <div className="mt-2 h-2 overflow-hidden rounded-full bg-secondary">
        <div
          className={`h-full rounded-full ${tone} transition-[width] duration-500`}
          style={{ width: `${pct}%` }}
        />
      </div>
    </div>
  );
}
