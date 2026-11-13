import { useEffect, useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, Download, Info, Sparkles } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Progress } from "@/components/ui/progress";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { getAgencyBilling, getAgencyOverview, generateAgencyBriefNow, exportRebilling, saveAgencyBilling } from "@/lib/agency-a2.functions";
import { agencyOverviewPool, clientHealth, healthRank, USAGE_KIND_LABELS } from "@/lib/agency-a2";
import type { UsageKind } from "@/lib/plans";
import { getClientAllowances, saveClientAllowances } from "@/lib/agency-a2.functions";

const kindShort: Record<UsageKind, string> = { analysis: "Analyses", lead_reveal: "Reveals", outreach: "Outreach" };
type ClientSource = { id: string; name: string; staff: { id: string; name: string }[] };

export function AgencyOverviewPanel({ orgId, role, clientSources }: { orgId: string; role: string; clientSources: ClientSource[] }) {
  const { data, isLoading, error, refetch } = useQuery({ queryKey: ["agency-overview", orgId], queryFn: () => getAgencyOverview({ data: { orgId } }) });
  const pool = agencyOverviewPool(data);
  const [health, setHealth] = useState("all"); const [staff, setStaff] = useState("all"); const [query, setQuery] = useState(""); const [busy, setBusy] = useState(false);
  const rows = useMemo(() => {
    if (!pool) return [];
    const clients = (data as any)?.clients ?? []; // eslint-disable-line @typescript-eslint/no-explicit-any
    return clients.map((c: any) => ({ ...c, ...clientHealth({ target: c.target, meetings: c.meetings, day: (data as any).day, daysInMonth: (data as any).daysInMonth, lastActivity: c.lastActivity, oldApprovals: c.oldApprovals, credits: c.credits }) })) // eslint-disable-line @typescript-eslint/no-explicit-any
      .filter((c: any) => (health === "all" || c.health === health) && c.name.toLowerCase().includes(query.toLowerCase())) // eslint-disable-line @typescript-eslint/no-explicit-any
      .filter((c: any) => staff === "all" || clientSources.find(s => s.id === c.spaceId)?.staff.some(p => p.id === staff)) // eslint-disable-line @typescript-eslint/no-explicit-any
      .sort((a: any, b: any) => healthRank(a.health) - healthRank(b.health) || a.name.localeCompare(b.name)); // eslint-disable-line @typescript-eslint/no-explicit-any
  }, [data, pool, health, staff, query, clientSources]);
  if (error || (!isLoading && !pool)) return <div role="alert" className="space-y-3"><p>Agency overview is unavailable. Your agency access may have changed.</p><Button variant="outline" onClick={() => void refetch()}>Try again</Button></div>;
  if (isLoading || !data) return <Skeleton className="h-96 w-full" />;
  if (!pool) return null;
  return <div className="space-y-6">
    <div className="surface flex flex-col gap-4 p-5 sm:flex-row sm:items-center sm:justify-between">
      <div><h2 className="font-semibold">Agency command center</h2><p className="mt-1 text-sm text-muted-foreground">Agency pool: {pool.analyses} of {pool.quotas.analysis ?? "∞"} analyses · {pool.reveals} of {pool.quotas.lead_reveal ?? "∞"} reveals used</p></div>
      {["owner", "admin"].includes(role) && <Button disabled={busy} onClick={async () => { setBusy(true); try { const r = await generateAgencyBriefNow({ data: { orgId } }); toast.success(r.state === "sent" ? "Weekly brief generated" : "This week's brief already exists"); } catch (e) { toast.error(e instanceof Error ? e.message : "Brief unavailable"); } finally { setBusy(false); } }}><Sparkles className="size-4" />{busy ? "Generating…" : "Generate now"}</Button>}
    </div>
    <div className="flex flex-col gap-3 md:flex-row">
      <Input aria-label="Search client overview" placeholder="Search clients" value={query} onChange={e => setQuery(e.target.value)} />
      <Select value={health} onValueChange={setHealth}><SelectTrigger aria-label="Health filter"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="all">All health</SelectItem><SelectItem value="On track">On track</SelectItem><SelectItem value="At risk">At risk</SelectItem><SelectItem value="Off track">Off track</SelectItem></SelectContent></Select>
      <Select value={staff} onValueChange={setStaff}><SelectTrigger aria-label="Staff filter"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="all">All staff</SelectItem>{((data as any).workload ?? []).map((w: any) => <SelectItem key={w.userId} value={w.userId}>{w.name}</SelectItem>)}</SelectContent></Select>{/* eslint-disable-line @typescript-eslint/no-explicit-any */}
    </div>
    <p className="flex items-start gap-2 text-xs text-muted-foreground"><Info className="mt-0.5 size-4 shrink-0" />Meeting booked means a prospect entered “Meeting Booked” through a meeting activity this month. Current month is compared with last month.</p>
    <div className="grid gap-4 xl:grid-cols-2">{rows.map((c: any) => <article key={c.spaceId} className="surface p-5">{/* eslint-disable-line @typescript-eslint/no-explicit-any */}
      <div className="flex flex-wrap items-start justify-between gap-2"><div><h3 className="font-semibold">{c.name}</h3><p className="mt-1 text-xs text-muted-foreground">{c.lastActivity ? `Last activity ${new Date(c.lastActivity).toLocaleDateString()}` : "No recorded client activity"}</p></div><span className={`rounded-full px-2.5 py-1 text-xs font-medium ${c.health === "On track" ? "bg-secondary text-success" : "bg-secondary text-warning"}`}>{c.health}</span></div>
      {c.reasons.length > 0 && <div className="mt-3 flex flex-wrap gap-1.5">{c.reasons.map((r: string) => <span key={r} className="rounded border border-border px-2 py-1 text-[11px] text-muted-foreground">{r}</span>)}</div>}
      <dl className="mt-4 grid grid-cols-2 gap-3 text-sm sm:grid-cols-4"><Metric label="Researched" now={c.researched} last={c.researchedLast} /><Metric label="Contacted" now={c.contacted} last={c.contactedLast} /><Metric label="Replies" now={c.replies} last={c.repliesLast} /><Metric label="Meetings" now={c.meetings} last={c.meetingsLast} /></dl>
      <div className="mt-4 flex items-center justify-between text-sm"><span className="text-muted-foreground">Open pipeline</span><span className="font-semibold tabular-nums">{Number(c.pipelineValue).toLocaleString()}</span></div>
      <div className="mt-4"><div className="flex justify-between text-xs"><span className="text-muted-foreground">Meeting target</span><span>{c.meetings} / {c.target ?? "—"}</span></div><Progress className="mt-2 h-2" value={c.target ? Math.min(100, c.meetings / c.target * 100) : 0} /></div>
      <div className="mt-4 space-y-1 border-t border-border pt-3 text-xs">{c.credits.map((u: any) => <div key={u.kind} className="flex justify-between gap-3"><span className="text-muted-foreground">{kindShort[u.kind as UsageKind]}</span><span className="tabular-nums">{u.used} / {u.limit ?? "No limit"}</span></div>)}</div>{/* eslint-disable-line @typescript-eslint/no-explicit-any */}
    </article>)}</div>
    {!rows.length && <div className="surface p-10 text-center text-sm text-muted-foreground">No clients match these filters.</div>}
    <section className="surface p-5"><h3 className="font-semibold">Team workload</h3><p className="mt-1 text-sm text-muted-foreground">Only work in clients you can access is counted.</p><div className="mt-4 overflow-x-auto"><table className="w-full min-w-[560px] text-left text-sm"><thead className="text-xs text-muted-foreground"><tr><th className="py-2">Staff</th><th>Open tasks</th><th>Pending approvals</th><th>Drafts awaiting review</th></tr></thead><tbody>{((data as any).workload ?? []).map((w: any) => <tr key={w.userId} className="border-t border-border"><td className="py-3"><span className="font-medium">{w.name}</span><span className="ml-2 text-xs capitalize text-muted-foreground">{w.role}</span></td><td>{w.openTasks}</td><td>{w.pendingApprovals}</td><td>{w.drafts}</td></tr>)}</tbody></table></div></section>{/* eslint-disable-line @typescript-eslint/no-explicit-any */}
  </div>;
}

function Metric({ label, now, last }: { label: string; now: number; last: number }) { return <div className="rounded-lg bg-secondary/60 p-3"><dt className="text-xs text-muted-foreground">{label}</dt><dd className="mt-1 text-lg font-semibold">{now}</dd><dd className="text-[11px] text-muted-foreground">last month {last}</dd></div>; }

export function AgencyBillingPanel({ orgId, clients }: { orgId: string; clients: ClientSource[] }) {
  const qc = useQueryClient(); const { data, isLoading } = useQuery({ queryKey: ["agency-billing", orgId], queryFn: () => getAgencyBilling({ data: { orgId } }) });
  const [settings, setSettings] = useState({ currency: "USD", analysis: 0, lead_reveal: 0, outreach: 0 }); const [retainers, setRetainers] = useState<Record<string, string>>({}); const [spaceId, setSpaceId] = useState("all"); const [busy, setBusy] = useState(false);
  useEffect(() => { if (data) { setSettings(data.settings); setRetainers(Object.fromEntries(data.retainers.map(r => [r.space_id, r.monthly_retainer?.toString() ?? ""]))); } }, [data]);
  if (isLoading || !data) return <Skeleton className="h-96 w-full" />;
  const period = new Date().toISOString().slice(0, 7);
  const save = async () => { setBusy(true); try { await saveAgencyBilling({ data: { orgId, settings, retainers: clients.map(c => ({ spaceId: c.id, monthlyRetainer: retainers[c.id] ? Number(retainers[c.id]) : null, currency: settings.currency })) } }); await qc.invalidateQueries({ queryKey: ["agency-billing", orgId] }); toast.success("Rebilling settings saved"); } catch (e) { toast.error(e instanceof Error ? e.message : "Could not save"); } finally { setBusy(false); } };
  const download = async () => { setBusy(true); try { const r = await exportRebilling({ data: { orgId, period, ...(spaceId !== "all" ? { spaceId } : {}) } }); const url = URL.createObjectURL(new Blob([r.csv], { type: "text/csv" })); const a = document.createElement("a"); a.href = url; a.download = r.filename; a.click(); URL.revokeObjectURL(url); toast.success("Rebilling CSV exported"); } catch (e) { toast.error(e instanceof Error ? e.message : "Could not export"); } finally { setBusy(false); } };
  return <div className="space-y-6"><section className="surface p-5"><h2 className="font-semibold">Rebilling and margin</h2><p className="mt-1 text-sm text-muted-foreground">Owner/admin only. Costs default from the org owner's plan price divided by quota.</p><div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">{(["analysis", "lead_reveal", "outreach"] as UsageKind[]).map(k => <label key={k} className="text-sm">{USAGE_KIND_LABELS[k]} unit cost<Input aria-label={`${USAGE_KIND_LABELS[k]} unit cost`} type="number" min="0" step="0.000001" value={settings[k]} onChange={e => setSettings(s => ({ ...s, [k]: Number(e.target.value) }))} /></label>)}<label className="text-sm">Currency<Input aria-label="Billing currency" value={settings.currency} maxLength={3} onChange={e => setSettings(s => ({ ...s, currency: e.target.value.toUpperCase() }))} /></label></div><Button className="mt-4" disabled={busy} onClick={save}>Save costs and retainers</Button></section>
    <section className="surface p-5"><h3 className="font-semibold">Client retainers and this month's margin</h3><div className="mt-4 space-y-3">{data.margins.map(m => <div key={m.spaceId} className="grid gap-2 rounded-lg border border-border p-3 sm:grid-cols-[1fr_160px_120px_120px] sm:items-center"><span className="font-medium">{m.name}</span><Input aria-label={`${m.name} monthly retainer`} type="number" min="0" placeholder="Retainer" value={retainers[m.spaceId] ?? ""} onChange={e => setRetainers(r => ({ ...r, [m.spaceId]: e.target.value }))} /><span className="text-sm text-muted-foreground">Cost {m.cost.toFixed(2)}</span><span className={`text-sm font-semibold ${m.margin < 0 ? "text-destructive" : "text-success"}`}>Margin {m.margin.toFixed(2)}</span></div>)}</div><p className="mt-4 text-sm font-semibold">Total margin: {data.total.toFixed(2)} {settings.currency}</p></section>
    <section className="surface flex flex-col gap-3 p-5 sm:flex-row sm:items-end"><div className="flex-1"><Label>Rebilling export</Label><Select value={spaceId} onValueChange={setSpaceId}><SelectTrigger aria-label="Rebilling client" className="mt-1.5"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="all">All clients</SelectItem>{clients.map(c => <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>)}</SelectContent></Select></div><Button disabled={busy} onClick={download}><Download className="size-4" />Export {period} CSV</Button></section>
  </div>;
}

export function ClientAllowancesPanel({ orgId, spaceId }: { orgId: string; spaceId: string }) {
  const qc = useQueryClient();
  const { data } = useQuery({ queryKey: ["client-allowances", orgId, spaceId], queryFn: () => getClientAllowances({ data: { orgId, spaceId } }) });
  const [values, setValues] = useState<Record<UsageKind, string>>({ analysis: "", lead_reveal: "", outreach: "" });
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (data) setValues(Object.fromEntries((["analysis", "lead_reveal", "outreach"] as UsageKind[]).map(kind => [kind, data.find(a => a.kind === kind)?.monthly_limit?.toString() ?? ""])) as Record<UsageKind, string>); }, [data]);
  return <section className="border-t border-border pt-4"><h3 className="text-sm font-medium">Monthly credit allowances</h3><p className="mt-1 text-xs text-muted-foreground">Leave blank for no client limit. The agency pool limit still applies. Alerts default to 80% and 100%.</p><div className="mt-3 grid gap-2 sm:grid-cols-3">{(["analysis", "lead_reveal", "outreach"] as UsageKind[]).map(kind => <label key={kind} className="text-xs text-muted-foreground">{USAGE_KIND_LABELS[kind]}<Input aria-label={`${USAGE_KIND_LABELS[kind]} monthly allowance`} type="number" min="0" placeholder="No limit" value={values[kind]} onChange={e => setValues(v => ({ ...v, [kind]: e.target.value }))} /></label>)}</div><Button className="mt-3" variant="outline" disabled={busy} onClick={async () => { setBusy(true); try { await saveClientAllowances({ data: { orgId, spaceId, allowances: (["analysis", "lead_reveal", "outreach"] as UsageKind[]).map(kind => ({ kind, monthlyLimit: values[kind] === "" ? null : Number(values[kind]), alertAtPct: 80 })) } }); await qc.invalidateQueries({ queryKey: ["client-allowances", orgId, spaceId] }); await qc.invalidateQueries({ queryKey: ["agency-overview", orgId] }); toast.success("Client allowances saved"); } catch (e) { toast.error(e instanceof Error ? e.message : "Could not save allowances"); } finally { setBusy(false); } }}>Save allowances</Button></section>;
}
