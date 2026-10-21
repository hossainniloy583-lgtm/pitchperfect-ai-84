import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { MoreHorizontal, BellOff, Clock3, ExternalLink, Pause, Play, Radar, Settings2, X } from "lucide-react";
import { formatDistanceToNow } from "date-fns";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { getDesk, saveDeskSettings, snoozeDeskItem, markSignal, setSignalMonitor, checkSignalsNow } from "@/lib/desk.functions";
import type { QueueItem } from "@/lib/desk";

const tz = () => (typeof Intl !== "undefined" ? Intl.DateTimeFormat().resolvedOptions().timeZone : "UTC");

export function WorkDeskQueue({ compact = false, counts, decisions = [] }: { compact?: boolean; counts?: { followUps: number; research: number; ready: number }; decisions?: { id: string; title: string; prospect: string; prospect_id: string; mission_id: string }[] }) {
  const qc = useQueryClient();
  const { data, isLoading } = useQuery({ queryKey: ["desk"], queryFn: () => getDesk({ data: { timezone: tz() } }) });
  const refresh = () => qc.invalidateQueries({ queryKey: ["desk"] });
  const brief = data?.brief?.items as { counts?: Record<string, number>; top?: { title: string; prospect: string }[] } | undefined;
  const items = data?.queue ?? [];

  const hide = async (i: QueueItem, days: number) => {
    await snoozeDeskItem({ data: { key: i.key, kind: i.kind, prospect_id: i.prospect_id, days } });
    if (i.kind === "new_signal" && days === 0) await markSignal({ data: { id: i.key.split(":")[1]!, status: "false_positive" } });
    refresh();
  };

  if (compact) {
    const visible = items.slice(0, decisions.length ? 2 : 3);
    return <div>
      <div className="mb-4 grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3">
        <div className="min-w-0"><p className="font-mono text-[10px] uppercase text-muted-foreground">Morning brief{data?.brief ? ` · ${data.brief.brief_date}` : ""}</p><div className="mt-3 flex flex-wrap gap-x-4 gap-y-2 text-xs text-muted-foreground"><span>Follow-ups <strong className="ml-1 text-foreground">{counts?.followUps ?? 0}</strong></span><span>Need research <strong className="ml-1 text-foreground">{counts?.research ?? 0}</strong></span><span>Ready <strong className="ml-1 text-foreground">{counts?.ready ?? 0}</strong></span></div></div>
        {data && <Popover><PopoverTrigger asChild><Button size="icon" variant="ghost" aria-label="Watching and desk settings" className="size-8"><MoreHorizontal className="size-4"/></Button></PopoverTrigger><PopoverContent className="w-80"><DeskSettings s={data.settings} watched={data.watched.length} lastCheck={data.lastCheck} onSaved={refresh}/></PopoverContent></Popover>}
      </div>
      <ul className="divide-y divide-border">
        {decisions[0] && <li className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 py-3 text-sm"><div className="min-w-0"><p className="truncate font-medium" title={decisions[0].title}>{decisions[0].title}</p><p className="truncate text-xs text-muted-foreground">{decisions[0].prospect}</p></div><div className="flex items-center gap-2"><span className="rounded-md bg-warning/10 px-2 py-1 text-[11px] text-warning">Decision{decisions.length > 1 ? ` · ${decisions.length}` : ""}</span><Button asChild size="sm" variant="ghost"><Link to="/prospects/$id/agents/$missionId" params={{id:decisions[0].prospect_id,missionId:decisions[0].mission_id}}>Open</Link></Button></div></li>}
        {visible.map(i => <li key={i.key} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 py-3 text-sm"><div className="min-w-0"><p className="truncate font-medium" title={`${i.title} · ${i.why_now}`}>{i.title}</p><p className="truncate text-xs text-muted-foreground" title={`${i.prospect} · ${i.source.label} · ${i.observed_at}`}>{i.prospect}</p></div><div className="flex shrink-0 items-center gap-1"><span className="max-w-24 truncate rounded-md bg-secondary px-2 py-1 text-[11px] text-muted-foreground" title={i.value}>{i.value.replace('/100','')}</span><Button asChild size="sm" variant="ghost">{i.action === "open_mission" && i.mission_id ? <Link to="/prospects/$id/agents/$missionId" params={{id:i.prospect_id,missionId:i.mission_id}}>Open</Link> : <Link to="/prospects/$id" params={{id:i.prospect_id}}>Open</Link>}</Button></div></li>)}
      </ul>
      {!visible.length && !decisions.length && <p className="py-5 text-sm text-muted-foreground">{isLoading ? "Building today's brief…" : "Nothing needs your decision right now."}</p>}
    </div>;
  }

  return (
    <section className="mt-5 border-b border-border pb-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-xs font-semibold uppercase text-primary">Morning brief{data?.brief ? ` · ${data.brief.brief_date}` : ""}</p>
          <h2 className="mt-1 text-xl font-semibold">Next best actions</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            {isLoading ? "Building today's brief…" : items.length ? `${items.length} suggestion${items.length === 1 ? "" : "s"} from your own records${brief?.counts?.["new_signal"] ? ` and ${brief.counts["new_signal"]} website signal(s)` : ""}. Rover prepares; you decide and send.` : "Nothing needs you right now."}
            {data?.settings.paused ? " Watching is paused." : ""}
          </p>
        </div>
        {data && <DeskSettings s={data.settings} watched={data.watched.length} lastCheck={data.lastCheck} onSaved={refresh} />}
      </div>
      <ul className="mt-4 space-y-2">
        {items.slice(0, 8).map((i) => (
          <li key={i.key} className="rounded-md border border-border bg-card p-3 text-sm">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="min-w-0">
                <p className="font-medium">
                  {i.is_new && <span className="mr-2 rounded bg-primary/10 px-1.5 py-0.5 text-[10px] font-semibold uppercase text-primary">New</span>}
                  {i.title} <span className="text-muted-foreground">· {i.prospect}</span>
                </p>
                <p className="mt-1 text-muted-foreground"><strong className="font-medium text-foreground">Why now:</strong> {i.why_now}</p>
                <p className="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted-foreground">
                  <span>Source: {i.source.url ? <a href={i.source.url} target="_blank" rel="noopener noreferrer" className="text-primary hover:underline">{i.source.label} <ExternalLink className="inline size-3" /></a> : i.source.label}</span>
                  <span><Clock3 className="inline size-3" /> {formatDistanceToNow(new Date(i.observed_at), { addSuffix: true })}</span>
                  <span>Value: {i.value}</span>
                  <span>Confidence: {i.confidence}</span>
                  <span>Effort: {i.effort}</span>
                </p>
                <p className="mt-1 text-xs text-muted-foreground">Your review: {i.review}</p>
              </div>
              <div className="flex shrink-0 gap-1">
                {i.action === "open_mission" && i.mission_id ? (
                  <Button asChild size="sm"><Link to="/prospects/$id/agents/$missionId" params={{ id: i.prospect_id, missionId: i.mission_id }}>Open</Link></Button>
                ) : (
                  <Button asChild size="sm"><Link to="/prospects/$id" params={{ id: i.prospect_id }}>Open</Link></Button>
                )}
                <Button size="sm" variant="ghost" title="Snooze 3 days" onClick={() => hide(i, 3)}><BellOff className="size-4" /></Button>
                <Button size="sm" variant="ghost" title={i.kind === "new_signal" ? "Not relevant (false positive)" : "Dismiss"} onClick={() => hide(i, 0)}><X className="size-4" /></Button>
              </div>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}

function DeskSettings({ s, watched, lastCheck, onSaved }: { s: { timezone: string; paused: boolean; daily_check_budget: number; monthly_check_budget: number; quiet_days: number }; watched: number; lastCheck: string | null; onSaved: () => void }) {
  const [f, setF] = useState({ daily: String(s.daily_check_budget), monthly: String(s.monthly_check_budget), quiet: String(s.quiet_days), timezone: s.timezone });
  const save = async (extra: { paused?: boolean } = {}) => {
    try {
      await saveDeskSettings({ data: { daily_check_budget: Number(f.daily), monthly_check_budget: Number(f.monthly), quiet_days: Number(f.quiet), timezone: f.timezone, ...extra } });
      toast.success("Saved");
      onSaved();
    } catch {
      toast.error("Check the numbers and try again.");
    }
  };
  return (
    <div className="flex items-center gap-2">
      <span className="text-xs text-muted-foreground"><Radar className="inline size-3.5" /> Watching {watched}{lastCheck ? ` · checked ${formatDistanceToNow(new Date(lastCheck), { addSuffix: true })}` : ""}</span>
      <Button size="sm" variant="outline" onClick={() => save({ paused: !s.paused })}>{s.paused ? <><Play className="size-4" /> Resume</> : <><Pause className="size-4" /> Pause</>}</Button>
      <Popover>
        <PopoverTrigger asChild><Button size="sm" variant="ghost" aria-label="Desk settings"><Settings2 className="size-4" /></Button></PopoverTrigger>
        <PopoverContent className="w-72 space-y-3">
          <p className="text-xs text-muted-foreground">Website checks are free page reads, limited so watching stays predictable.</p>
          <div><Label>Checks per day</Label><Input type="number" min={0} max={200} value={f.daily} onChange={(e) => setF({ ...f, daily: e.target.value })} /></div>
          <div><Label>Checks per month</Label><Input type="number" min={0} max={5000} value={f.monthly} onChange={(e) => setF({ ...f, monthly: e.target.value })} /></div>
          <div><Label>Don't repeat an alert for (days)</Label><Input type="number" min={1} max={60} value={f.quiet} onChange={(e) => setF({ ...f, quiet: e.target.value })} /></div>
          <div><Label>Time zone</Label><Input value={f.timezone} onChange={(e) => setF({ ...f, timezone: e.target.value })} /></div>
          <Button size="sm" className="w-full" onClick={() => save()}>Save</Button>
        </PopoverContent>
      </Popover>
    </div>
  );
}

/** Per-prospect approval to watch its website for hiring, announcements and changes. */
export function WatchProspect({ prospectId }: { prospectId: string }) {
  const qc = useQueryClient();
  const { data } = useQuery({ queryKey: ["desk"], queryFn: () => getDesk({ data: { timezone: tz() } }) });
  const on = !!data?.watched.includes(prospectId);
  const [busy, setBusy] = useState(false);
  const toggle = async () => {
    setBusy(true);
    try {
      await setSignalMonitor({ data: { prospect_id: prospectId, on: !on } });
      if (!on) {
        const r = await checkSignalsNow({ data: { prospect_id: prospectId } });
        toast.success(r.outcome === "checked" ? "Watching. First check saved as a baseline." : r.outcome === "fetch_failed" ? "Watching. The website couldn't be read today; Rover will try again tomorrow." : "Watching. Rover will check on the next run.");
      }
      qc.invalidateQueries({ queryKey: ["desk"] });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not update watching.");
    } finally {
      setBusy(false);
    }
  };
  return (
    <Button size="sm" variant={on ? "secondary" : "outline"} disabled={busy || !data} onClick={toggle} title="Check their website weekly for hiring, announcements and changes">
      <Radar className="size-4" /> {on ? "Watching website" : "Watch website"}
    </Button>
  );
}
