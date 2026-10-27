import { useEffect, useState } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { ArrowUp, Plus, Sparkles, ArrowRight, Clock3 } from "lucide-react";
import { formatDistanceToNow } from "date-fns";
import { AppShell, useMyContext } from "@/components/app-shell";
import { EmptyState } from "@/components/data-bits";
import { listProspects } from "@/lib/prospects.functions";
import { listActionCenter } from "@/lib/workflow.functions";
import { listPendingDecisions } from "@/lib/agents.functions";
import { getDashboardAnalytics } from "@/lib/dashboard.functions";
import { distributionInsight, pluralize, RANGES, type RangeDays } from "@/lib/dashboard";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { WorkDeskQueue } from "@/components/work-desk";
import { CAT, OTHER, Card, DataTable, Donut, Empty, HBars, Heatmap, Sparkline, TrendChart } from "@/components/dashboard-charts";
import { cn } from "@/lib/utils";
import { CourtBriefLine } from "@/components/court-shared";

export const Route = createFileRoute("/_authenticated/dashboard")({
  head: () => ({
    meta: [
      { title: "Overview — Rover" },
      { name: "description", content: "Your prospecting analytics, opportunities and recent activity at a glance." },
      { name: "robots", content: "noindex" },
      { property: "og:title", content: "Overview — Rover" },
      { property: "og:description", content: "Your prospecting analytics at a glance." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: Dashboard,
});

const RANGE_KEY = "rover.dashboard.range";
const rangeLabel = (r: RangeDays) => (r === 0 ? "All time" : `${r} days`);

function greeting() {
  const h = new Date().getHours();
  if (h < 12) return "Good morning";
  if (h < 18) return "Good afternoon";
  return "Good evening";
}

function Dashboard() {
  const { data: me } = useMyContext();
  const [range, setRange] = useState<RangeDays>(90);
  useEffect(() => {
    const v = Number(localStorage.getItem(RANGE_KEY));
    if (RANGES.includes(v as RangeDays) && localStorage.getItem(RANGE_KEY) !== null) setRange(v as RangeDays);
  }, []);
  const pick = (r: RangeDays) => { setRange(r); localStorage.setItem(RANGE_KEY, String(r)); };

  const { data: prospects, isLoading } = useQuery({ queryKey: ["prospects"], queryFn: () => listProspects() });
  const { data: followUps } = useQuery({ queryKey: ["action-center"], queryFn: () => listActionCenter() });
  const { data: decisions } = useQuery({ queryKey: ["pending-decisions"], queryFn: () => listPendingDecisions() });
  const { data: a, isFetching } = useQuery({
    queryKey: ["dashboard-analytics", range],
    queryFn: () => getDashboardAnalytics({ data: { rangeDays: range } }),
    placeholderData: keepPreviousData,
  });

  const rows = prospects ?? [];
  const outreachReady = rows.filter((p) => p.opportunity_score != null && ["New", "Reviewed", "Ready to Contact"].includes(p.status)).length;
  const due = (followUps ?? []).filter((x) => x.due_at && new Date(x.due_at).getTime() <= Date.now() && !["Won", "Lost"].includes(x.prospects?.status ?? ""));
  const needsReview = rows.filter((p) => p.opportunity_score == null).length;
  const firstName = (me?.profile?.full_name ?? "").split(" ")[0];
  const prior = range === 0 ? "" : ` vs prior ${range}d`;

  return (
    <AppShell
      title={`${greeting()}${firstName ? `, ${firstName}` : ""}`}
      subtitle="Here's what's happening with your prospecting."
      actions={<Button asChild size="sm"><Link to="/prospects/new"><Plus className="size-4" /> Add prospect</Link></Button>}
    >
      <div className="dashboard-view">
      <div className="mb-6 flex flex-wrap items-center gap-3">
        <span className="text-xs text-muted-foreground">Range</span>
        <div role="radiogroup" aria-label="Range" className="inline-flex rounded-lg border border-border bg-card p-0.5">
          {RANGES.map((r) => (
            <Button variant="ghost" size="sm" key={r} role="radio" aria-checked={range === r} onClick={() => pick(r)} className={cn("rounded-md px-3 py-1 text-xs", range === r ? "bg-accent font-medium text-primary" : "text-muted-foreground hover:text-foreground")}>{rangeLabel(r)}</Button>
          ))}
        </div>
      </div>

      <FindLeadsBar />
      <CourtBriefLine />

      {!a ? (
        <div className="dash-kpis dash-card mt-6">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-32 rounded-2xl" />)}</div>
      ) : (
        <div className={cn("mt-6 space-y-6 transition-opacity", isFetching && "opacity-60")}>
          <div className="dash-kpis dash-card !p-0">
            <Kpi label="Prospects added" value={a.kpis.added} prev={a.previous?.added} prior={prior} spark={a.weekly.map((w) => w.added)} hint={`${a.kpis.high} high opportunities (80+)`} />
            <Kpi label="Avg opportunity score" value={a.kpis.avgScore} prev={a.previous?.avgScore} prior={prior} spark={a.weekly.map((w) => w.avgScore)} hint={a.kpis.added ? `${Math.round((a.kpis.analyzed / a.kpis.added) * 100)}% of prospects analyzed` : "No prospects in range"} />
            <Kpi label="Outreach sent" value={a.kpis.contacted} prev={a.previous?.contacted} prior={prior} spark={a.weekly.map((w) => w.contacted)} hint={`${pluralize(a.kpis.contacted, "prospect")} contacted`} />
            <Kpi label="Reply rate" value={a.kpis.replyRate} suffix="%" prev={a.previous?.replyRate} prior={prior} spark={a.weekly.map((w) => w.replies)} hint={`${a.kpis.replied} replied of ${a.kpis.contacted} contacted`} />
          </div>

          <div className="dash-grid">
            <Card title="Today" span="dash-s7">
              <WorkDeskQueue compact counts={{ followUps: due.length, research: needsReview, ready: outreachReady }} decisions={decisions ?? []} />
            </Card>

            {(() => {
              const m = a.opportunityMix; const items = [{ label: "High (80+)", value: m.high, color: "var(--tier-high)" }, { label: "Medium (60–79)", value: m.medium, color: "var(--tier-medium)" }, { label: "Low (<60)", value: m.low, color: "var(--tier-low)" }];
              const total = m.high + m.medium + m.low;
              return (
                <Card title="Opportunity mix" span="dash-s5" table={total ? <DataTable head={["Tier", "Prospects"]} rows={items.map((i) => [i.label, i.value])} /> : undefined}>
                  {total ? <Donut items={items} center={<><span className="text-3xl font-semibold tabular-nums">{m.avg}</span><span className="text-[10px] text-muted-foreground">avg score</span></>} /> : <Empty>Scores appear here once Rover analyzes prospects added in this range.</Empty>}
                </Card>
              );
            })()}

            <Card title="Prospects over time" span="dash-s8" table={<DataTable head={["Week", "Added", "Contacted"]} rows={a.weekly.map((w) => [w.week, w.added, w.contacted])} />}>
              {a.weekly.some((w) => w.added || w.contacted) ? <TrendChart data={a.weekly} /> : <Empty>Weekly trends appear once prospects are added or contacted in this range.</Empty>}
            </Card>

            {(() => {
              const items = [...a.channels.map((c, i) => ({ label: c.channel, value: c.sent, color: CAT[["Email", "WhatsApp", "Instagram", "LinkedIn"].indexOf(c.channel)] ?? CAT[i] ?? OTHER })), ...(a.unloggedContacted ? [{ label: "Not logged", value: a.unloggedContacted, color: OTHER }] : [])];
              const best = a.channels.filter((c) => c.sent >= 3).sort((x, y) => y.replies / y.sent - x.replies / x.sent)[0];
              return (
                <Card title="Outreach by channel" span="dash-s4" table={items.length ? <DataTable head={["Channel", "Sent", "Replies"]} rows={a.channels.map((c) => [c.channel, c.sent, c.replies])} /> : undefined}
                  insight={a.unloggedContacted ? `${pluralize(a.unloggedContacted, "prospect")} contacted without a logged channel.` : best && a.channels.filter((c) => c.sent >= 3 && c.replies / c.sent === best.replies / best.sent).length === 1 ? `${best.channel} has the best reply rate (${Math.round((best.replies / best.sent) * 100)}%).` : undefined}>
                  {items.length ? <Donut items={items} /> : <Empty>{a.unloggedContacted ? `${a.unloggedContacted} prospect${a.unloggedContacted === 1 ? " is" : "s are"} marked Contacted, but no channel was logged. ` : ""}Channel stats appear once Rover records how each message was sent.</Empty>}
                </Card>
              );
            })()}

            {(() => {
              const f = a.funnel; const found = f[0]?.count ?? 0;
              let drop: { from: string; to: string; rate: number } | null = null;
              for (let i = 1; i < f.length; i++) { const previous = f[i - 1]; const current = f[i]; if (!previous?.count || !current) continue; const rate = Math.round(current.count / previous.count * 100); if (!drop || rate < drop.rate) drop = { from: previous.stage, to: current.stage, rate }; }
              return (
                <Card title="Pipeline" span="dash-s7" table={found ? <DataTable head={["Stage", "Reached"]} rows={f.map((s) => [s.stage, s.count])} /> : undefined} insight={found && drop ? `Biggest drop: ${drop.from} → ${drop.to} (${drop.rate}% move on)` : undefined}>
                  {found ? (
                    <ul className="space-y-2">{f.map((s, i) => (
                      <li key={s.stage} tabIndex={0} className={cn("grid grid-cols-[100px_minmax(0,1fr)_24px_40px] items-center gap-2 text-xs focus-visible:outline-2 focus-visible:outline-ring", !s.count && "opacity-40")} aria-label={`${s.stage}: ${s.count}`}>
                        <span className="truncate">{s.stage}</span>
                        <div className="dash-track h-2"><div className="dash-bar h-2" style={{ width: `${(s.count / found) * 100}%`, background: `color-mix(in oklab, var(--funnel-from) ${100 - (i / 6) * 100}%, var(--funnel-to))` }} /></div>
                        <span className="text-right tabular-nums">{s.count}</span><span className="text-right tabular-nums text-muted-foreground">{i > 0 && s.count && f[i - 1]?.count ? `${Math.round(s.count / (f[i - 1]?.count ?? 1) * 100)}%` : "—"}</span>
                      </li>))}</ul>
                  ) : <Empty>Your funnel appears once prospects are added in this range.</Empty>}
                </Card>
              );
            })()}

            <Card title="Rover Team work" span="dash-s5" table={a.teamWork.agents.length ? <DataTable head={["Teammate", "Tasks"]} rows={a.teamWork.agents.map((t) => [t.name, t.tasks])} /> : undefined}
              insight={a.teamWork.checked ? `Verifier checked ${pluralize(a.teamWork.checked, "output")} · ${a.teamWork.sentBack} sent back for a fix.` : undefined}>
              {a.teamWork.agents.length ? <HBars color="var(--cat-1)" items={a.teamWork.agents.map((t) => ({ label: t.name, value: t.tasks }))} /> : <Empty>Completed teammate tasks appear once a Rover Team mission runs on prospects in this range.</Empty>}
            </Card>

            {(() => {
              const total = a.industries.reduce((x, y) => x + y.count, 0);
              return (
                <Card title="Industry mix" span="dash-s4" table={total ? <DataTable head={["Industry", "Prospects"]} rows={a.industries.map((i) => [i.label, i.count])} /> : undefined} insight={distributionInsight(a.industries, "industry")}>
                  {total ? <Donut items={a.industries.map((i) => ({ label: i.label, value: i.count, color: i.label === "Other" ? OTHER : CAT[[...i.label.toLowerCase()].reduce((n, c) => (n * 31 + c.charCodeAt(0)) >>> 0, 0) % CAT.length] ?? OTHER }))} /> : <Empty>Industries appear once prospects are added in this range.</Empty>}
                </Card>
              );
            })()}
            <Card title="Where they are" span="dash-s4" table={a.countries.length ? <DataTable head={["Country", "Prospects"]} rows={a.countries.map((c) => [c.label, c.count])} /> : undefined} insight={distributionInsight(a.countries, "country")}>
              {a.countries.length ? <HBars color="var(--cat-1)" items={a.countries.map((c) => ({ label: c.label, value: c.count }))} /> : <Empty>Countries appear once prospects with a location are added in this range.</Empty>}
            </Card>
            <Card title="Best-fit services" span="dash-s4" table={a.services.length ? <DataTable head={["Service", "Prospects", "Avg score"]} rows={a.services.map((s) => [s.label, s.count, s.avgScore ?? "—"])} /> : undefined} insight={distributionInsight(a.services, "service")}>
              {a.services.length ? <HBars color="var(--cat-1)" items={a.services.map((s) => ({ label: s.label, value: s.count, ...(s.avgScore != null ? { tip: `avg score ${s.avgScore}` } : {}) }))} /> : <Empty>Recommended services appear once Rover analyzes prospects in this range.</Empty>}
            </Card>

            {(() => {
              const days = a.activity.map((d) => ({ date: d.date, total: d.created + d.analyses + d.contacted + d.replied }));
              const busiest = days.reduce((x, y) => (y.total > x.total ? y : x), { date: "", total: 0 });
              return (
                <Card title="Activity" span="dash-s7" table={<DataTable head={["Date", "Added", "Analyses", "Contacted", "Replied"]} rows={a.activity.filter((d) => d.created + d.analyses + d.contacted + d.replied).map((d) => [d.date, d.created, d.analyses, d.contacted, d.replied])} />}
                  insight={busiest?.total ? `Busiest day: ${new Date(busiest.date + "T00:00:00Z").toLocaleDateString(undefined, { weekday: "long", month: "short", day: "numeric", timeZone: "UTC" })} (${busiest.total} events).` : undefined}>
                  {busiest?.total ? <Heatmap days={days} /> : <Empty>Daily activity from the last 12 weeks appears once you add, analyze or contact prospects.</Empty>}
                </Card>
              );
            })()}
            <Card title="Plan usage" span="dash-s5">
              {a.usage ? (
                <div className="space-y-4">
                  <Meter label="Analyses" used={a.usage.analyses_used} limit={a.usage.analysis_limit} />
                  <Meter label="Lead reveals" used={a.usage.lead_reveals_used} limit={a.usage.lead_reveal_limit} />
                  <Meter label="Outreach drafts" used={a.usage.outreach_used} limit={null} />
                </div>
              ) : <Empty>Usage for this month appears after your first analysis or reveal.</Empty>}
            </Card>
          </div>
        </div>
      )}

      <div className="mt-6">
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-base font-semibold">Recent prospects</h2>
          <Button asChild variant="ghost" size="sm"><Link to="/prospects">View all</Link></Button>
        </div>
        {isLoading ? (
          <div className="surface space-y-3 p-5">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-10 w-full" />)}</div>
        ) : rows.length === 0 ? (
          <EmptyState icon={<Plus className="size-5" />} title="No prospects yet" body="Analyze your first business to discover potential opportunities." action={<Button asChild><Link to="/prospects/new">Analyze Prospect</Link></Button>} />
        ) : (
          <div className="surface overflow-x-auto">
            <table className="w-full min-w-[720px] text-sm">
              <thead><tr className="border-b border-border text-left text-xs text-muted-foreground">{["Business", "Industry", "Location", "Opportunity", "Recommended", "Status", "Added"].map((h) => <th key={h} className="px-5 py-3 font-medium">{h}</th>)}</tr></thead>
              <tbody>
                {rows.slice(0, 6).map((p) => (
                  <tr key={p.id} className="border-b border-border last:border-0 hover:bg-secondary/60">
                    <td className="px-5 py-3 font-medium"><Link to="/prospects/$id" params={{ id: p.id }} className="hover:underline">{p.business_name}</Link></td>
                    <td className="px-5 py-3 text-muted-foreground"><span className="block max-w-36 truncate" title={p.industry ?? ""}>{p.industry || "—"}</span></td>
                    <td className="px-5 py-3 text-muted-foreground"><span className="block max-w-40 truncate" title={[p.city, p.country].filter(Boolean).join(", ")}>{[p.city, p.country].filter(Boolean).join(", ") || "—"}</span></td>
                    <td className="px-5 py-3">{p.opportunity_score == null ? <span className="text-muted-foreground">—</span> : (
                      <span className="flex items-center gap-2"><span className="w-7 tabular-nums">{p.opportunity_score}</span><span className="h-1.5 w-16 rounded bg-secondary"><span className="dash-bar block h-1.5 rounded" style={{ width: `${p.opportunity_score}%`, background: p.opportunity_score >= 80 ? "var(--tier-high)" : p.opportunity_score >= 60 ? "var(--tier-medium)" : "var(--tier-low)" }} /></span></span>
                    )}</td>
                    <td className="px-5 py-3 text-muted-foreground">{p.recommended_service ?? "—"}</td>
                    <td className="px-5 py-3"><span className={cn("dash-status", ["Contacted", "Meeting Booked", "Qualified"].includes(p.status) && "dash-status-contacted", ["Replied", "Won"].includes(p.status) && "dash-status-replied")}>{p.status}</span></td>
                    <td className="px-5 py-3 whitespace-nowrap text-muted-foreground">{formatDistanceToNow(new Date(p.created_at), { addSuffix: true })}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
      </div>
    </AppShell>
  );
}

function Kpi({ label, value, prev, prior, spark, hint, suffix = "" }: { label: string; value: number | null; prev: number | null | undefined; prior: string; spark: (number | null)[]; hint: string; suffix?: string }) {
  const d = value != null && prev != null ? value - prev : null;
  return <div className="dash-kpi">
    <p className="text-xs text-muted-foreground">{label}</p>
    <div className="my-3 flex min-h-10 items-center gap-3"><span className="text-4xl font-semibold tabular-nums">{value == null ? "—" : `${value}${suffix}`}</span>{d != null && <span title={`${d >= 0 ? "+" : ""}${d}${suffix}${prior}`} className={cn("rounded-full px-2 py-1 text-[10px] tabular-nums", d >= 0 ? "bg-success/10 text-success" : "bg-destructive/10 text-destructive")}>{d >= 0 ? "▲" : "▼"} {Math.abs(d)}{suffix}</span>}</div>
    <Sparkline values={spark}/><p className="mt-3 text-xs text-muted-foreground">{hint}</p>
  </div>;
}

function Meter({ label, used, limit }: { label: string; used: number; limit: number | null }) {
 const pct = limit ? Math.min(100, used / limit * 100) : 0;
 const fmt = (v: number) => v.toLocaleString();
 return <div><div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2 text-xs"><span className="font-medium">{label}</span><span className="text-right tabular-nums text-muted-foreground">{limit ? <>{fmt(used)} of {fmt(limit)}<span className="ml-3">{fmt(Math.max(0,limit-used))} left</span></> : `${fmt(used)} this month · No limit`}</span></div><div className="dash-track mt-2.5 h-1.5"><div className="dash-bar h-1.5" style={{width:`${pct}%`, minWidth: used > 0 ? '3px' : '0', background:CAT[0]}}/></div></div>;
}

function FindLeadsBar() {
  const [value, setValue] = useState("");
  const navigate = useNavigate();
  return (
    <form
      className="surface flex items-center gap-2 p-2 pl-4 focus-within:ring-2 focus-within:ring-ring"
      onSubmit={(e) => { e.preventDefault(); const q = value.trim(); if (q) navigate({ to: "/leads", search: { q } }); }}
    >
      <span className="shrink-0 text-sm font-semibold">Find leads</span>
      <Input value={value} onChange={(e) => setValue(e.target.value)} placeholder="e.g. Gym owners in Manchester with under 50 staff" className="h-9 border-0 shadow-none focus-visible:ring-0" aria-label="Describe your ideal leads" />
      <Button type="submit" size="icon" disabled={!value.trim()} aria-label="Find leads"><ArrowUp className="size-4" /></Button>
    </form>
  );
}
