import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { BookOpen, Check, ShieldCheck, X } from "lucide-react";
import { getClientPlaybooks, saveClientPlaybook } from "@/lib/client-playbooks.functions";
import { decideClientManagerApproval, getClientApprovals, saveClientApprovalSettings } from "@/lib/approval-chain.functions";
import { getClientGuardrails, saveClientGuardrails } from "@/lib/client-guardrails.functions";
import { getClientServiceTargets, saveClientServiceTargets } from "@/lib/agency-sla.functions";
import { LEVELS, type Action, type Level } from "@/lib/agents/guardrails";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import { Label } from "./ui/label";
import { Textarea } from "./ui/textarea";
import { Checkbox } from "./ui/checkbox";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "./ui/select";
import { ClientSendersTab } from "./client-senders";
import { ClientHubSpotTab } from "./client-hubspot";
import { SuppressionPanel } from "./suppression-panel";

type Scope = { orgId: string; spaceId: string };
type Tab = "playbook" | "senders" | "hubspot" | "approvals" | "guardrails" | "suppression";
type ClientPlaybook = { id: string; assigned_space_id: string | null; name: string; version: number };

export function ClientOperationsPanel({ orgId, spaceId }: Scope) {
  const [tab, setTab] = useState<Tab>("playbook");
  return <section className="border-t border-border pt-4">
    <div className="flex flex-wrap gap-1" role="tablist" aria-label="Client operations">
      {(["playbook", "senders", "hubspot", "approvals", "guardrails", "suppression"] as const).map(value => <Button key={value} size="sm" role="tab" aria-selected={tab === value} variant={tab === value ? "default" : "outline"} onClick={() => setTab(value)}>{value === "playbook" ? "Playbook" : value === "senders" ? "Senders" : value === "hubspot" ? "HubSpot" : value === "approvals" ? "Approvals" : value === "guardrails" ? "Guardrails" : "Suppression"}</Button>)}
    </div>
    <div className="mt-4">{tab === "playbook" ? <PlaybookTab orgId={orgId} spaceId={spaceId} /> : tab === "senders" ? <ClientSendersTab orgId={orgId} spaceId={spaceId} /> : tab === "hubspot" ? <ClientHubSpotTab orgId={orgId} spaceId={spaceId} /> : tab === "approvals" ? <ApprovalsTab orgId={orgId} spaceId={spaceId} /> : tab === "guardrails" ? <GuardrailsTab orgId={orgId} spaceId={spaceId} /> : <SuppressionPanel scope={{ orgId, spaceId }} allowOrgWide />}</div>
  </section>;
}

function PlaybookTab(scope: Scope) {
  const qc = useQueryClient();
  const query = useQuery({ queryKey: ["client-playbooks", scope], queryFn: () => getClientPlaybooks({ data: scope }) });
  const [name, setName] = useState(""); const [icp, setIcp] = useState(""); const [angle, setAngle] = useState(""); const [tone, setTone] = useState("Direct and factual");
  const [banned, setBanned] = useState(""); const [channels, setChannels] = useState("email"); const [instruction, setInstruction] = useState("Research observed evidence and separate it from inference and unknowns.");
  const [busy, setBusy] = useState(false);
  const assigned = query.data?.find((p: ClientPlaybook) => p.assigned_space_id === scope.spaceId);
  const save = async () => {
    setBusy(true);
    try {
      await saveClientPlaybook({ data: { ...scope, name, description: `Client playbook for ${name}`, icp, offerAngle: angle, tone, bannedClaims: banned.split("\n").map(v => v.trim()).filter(Boolean), channelMix: channels.split(",").map(v => v.trim()).filter(Boolean), steps: [{ agent_id: "researcher", instruction }] } });
      await qc.invalidateQueries({ queryKey: ["client-playbooks", scope] }); setName(""); toast.success("Playbook created and assigned");
    } catch (error) { toast.error(error instanceof Error ? error.message : "Could not save playbook"); } finally { setBusy(false); }
  };
  return <div className="space-y-4">
    <div><h3 className="text-sm font-medium">Client playbook</h3><p className="mt-1 text-xs text-muted-foreground">Analysis, lead finding and outreach in this client use only its assigned playbook and scoped knowledge.</p>{assigned && <p className="mt-2 rounded-md bg-secondary px-3 py-2 text-xs">Assigned: <strong>{assigned.name}</strong> · v{assigned.version}</p>}</div>
    {query.data && query.data.length > 0 && <div className="space-y-2">{query.data.map((p: ClientPlaybook) => <div key={p.id} className="flex items-center justify-between gap-2 rounded-md border border-border p-2 text-xs"><span className="min-w-0 truncate">{p.name}</span><span className="text-muted-foreground">{p.assigned_space_id === scope.spaceId ? "Assigned" : "Available"}</span></div>)}</div>}
    <div className="grid gap-3 sm:grid-cols-2"><Field id="playbook-name" label="Playbook name"><Input id="playbook-name" value={name} onChange={e => setName(e.target.value)} maxLength={60} /></Field><Field id="playbook-tone" label="Tone"><Input id="playbook-tone" value={tone} onChange={e => setTone(e.target.value)} maxLength={500} /></Field></div>
    <Field id="playbook-icp" label="Ideal customer profile"><Textarea id="playbook-icp" value={icp} onChange={e => setIcp(e.target.value)} maxLength={4000} /></Field>
    <Field id="playbook-angle" label="Offer angle"><Textarea id="playbook-angle" value={angle} onChange={e => setAngle(e.target.value)} maxLength={2000} /></Field>
    <div className="grid gap-3 sm:grid-cols-2"><Field id="playbook-banned" label="Banned claims (one per line)"><Textarea id="playbook-banned" value={banned} onChange={e => setBanned(e.target.value)} /></Field><Field id="playbook-channels" label="Channel mix (comma separated)"><Input id="playbook-channels" value={channels} onChange={e => setChannels(e.target.value)} /></Field></div>
    <Field id="playbook-step" label="First research step"><Textarea id="playbook-step" value={instruction} onChange={e => setInstruction(e.target.value)} maxLength={500} /></Field>
    <Button disabled={busy || !name.trim() || !instruction.trim()} onClick={save}><BookOpen className="size-4" />{busy ? "Saving…" : "Create and assign playbook"}</Button>
  </div>;
}

function ApprovalsTab(scope: Scope) {
  const qc = useQueryClient();
  const query = useQuery({ queryKey: ["client-approvals", scope], queryFn: () => getClientApprovals({ data: scope }) });
  const [selected, setSelected] = useState<string[]>(["outreach"]); const [busy, setBusy] = useState(false);
  const save = async () => { setBusy(true); try { await saveClientApprovalSettings({ data: { ...scope, managerReviewFor: selected as ("outreach" | "leads" | "reports")[] } }); await query.refetch(); toast.success("Approval settings saved"); } catch (e) { toast.error(e instanceof Error ? e.message : "Could not save"); } finally { setBusy(false); } };
  const decide = async (requestId: string | undefined, reportId: string | undefined, decision: "approved" | "rejected") => { try { await decideClientManagerApproval({ data: { ...(requestId ? { requestId } : { reportId: reportId! }), decision } }); await qc.invalidateQueries({ queryKey: ["client-approvals", scope] }); toast.success(decision === "approved" ? "Approved for the next step" : "Returned for revision"); } catch (e) { toast.error(e instanceof Error ? e.message : "Decision failed"); } };
  const current = query.data?.settings?.manager_review_for ?? [];
  useEffect(() => { if (query.data) setSelected(current); }, [query.data]); // eslint-disable-line react-hooks/exhaustive-deps
  return <div className="space-y-5">
    <section><h3 className="text-sm font-medium">Manager review required for</h3><div className="mt-3 grid gap-2 sm:grid-cols-3">{(["outreach", "leads", "reports"] as const).map(kind => <label key={kind} className="flex items-center gap-2 rounded-md border border-border p-2 text-sm capitalize"><Checkbox checked={selected.includes(kind)} onCheckedChange={checked => { const base = selected; setSelected(checked ? [...new Set([...base, kind])] : base.filter(v => v !== kind)); }} />{kind}</label>)}</div><Button className="mt-3" size="sm" disabled={busy} onClick={save}>Save approval settings</Button></section>
    <section><h3 className="text-sm font-medium">Waiting for manager</h3><div className="mt-2 space-y-2">
      {query.data?.requests.filter(r => r.status === "pending_manager").map(r => <ApprovalRow key={r.id} title={r.title} detail={`${r.kind} · body-hash bound${senderSummary(r.client_share_items)}`} onApprove={() => decide(r.id, undefined, "approved")} onReject={() => decide(r.id, undefined, "rejected")} />)}
      {query.data?.reports.filter(r => !r.shared_at && !r.manager_decision_by).map(r => <ApprovalRow key={r.id} title={`${r.period_kind === "week" ? "Weekly" : "Monthly"} report`} detail={`${r.period_start} to ${r.period_end}`} onApprove={() => decide(undefined, r.id, "approved")} onReject={() => decide(undefined, r.id, "rejected")} />)}
      {query.data && !query.data.requests.some(r => r.status === "pending_manager") && !query.data.reports.some(r => !r.shared_at && !r.manager_decision_by) && <p className="text-sm text-muted-foreground">Nothing is waiting for manager review.</p>}
    </div></section>
  </div>;
}

function senderSummary(items: { snapshot: unknown }[]) {
  const senders = items.flatMap(item => {
    const sender = (item.snapshot as { sender?: { fromName?: string; fromEmail?: string; verified?: boolean } | null }).sender;
    return sender?.fromEmail ? [`${sender.fromName ?? "Sender"} <${sender.fromEmail}> · ${sender.verified ? "verified" : "not verified"}`] : [];
  });
  return senders.length ? ` · From ${[...new Set(senders)].join(", ")}` : "";
}

function ApprovalRow({ title, detail, onApprove, onReject }: { title: string; detail: string; onApprove: () => void; onReject: () => void }) {
  return <div className="rounded-md border border-border p-3"><p className="text-sm font-medium">{title}</p><p className="mt-1 text-xs text-muted-foreground">{detail}</p><div className="mt-3 flex gap-2"><Button size="sm" onClick={onApprove}><Check className="size-4" />Approve</Button><Button size="sm" variant="outline" onClick={onReject}><X className="size-4" />Reject</Button></div></div>;
}

function GuardrailsTab(scope: Scope) {
  const query = useQuery({ queryKey: ["client-guardrails", scope], queryFn: () => getClientGuardrails({ data: scope }) });
  const targets = useQuery({ queryKey: ["client-service-targets", scope], queryFn: () => getClientServiceTargets({ data: scope }) });
  const [autonomy, setAutonomy] = useState<Partial<Record<Action, Level>>>({}); const [sendCap, setSendCap] = useState("50"); const [creditBudget, setCreditBudget] = useState("100"); const [kill, setKill] = useState(false);
  const [hours, setHours] = useState("24"); const [cadence, setCadence] = useState<"week" | "month">("month"); const [busy, setBusy] = useState(false);
  const loaded = query.data?.settings;
  useEffect(() => {
    if (loaded) { setAutonomy((loaded.autonomy ?? {}) as Partial<Record<Action, Level>>); setSendCap(loaded.daily_send_cap?.toString() ?? ""); setCreditBudget(loaded.daily_credit_budget?.toString() ?? ""); setKill(loaded.kill_switch); }
  }, [loaded]);
  useEffect(() => { if (targets.data) { setHours(targets.data.reply_within_hours.toString()); setCadence(targets.data.report_cadence === "week" ? "week" : "month"); } }, [targets.data]);
  const currentAutonomy = autonomy;
  const save = async () => { setBusy(true); try { await Promise.all([
    saveClientGuardrails({ data: { ...scope, autonomy: currentAutonomy, dailySendCap: sendCap ? Number(sendCap) : null, dailyCreditBudget: creditBudget ? Number(creditBudget) : null, killSwitch: kill } }),
    saveClientServiceTargets({ data: { ...scope, replyWithinHours: Number(hours), reportCadence: cadence } }),
  ]); await Promise.all([query.refetch(), targets.refetch()]); setAutonomy(currentAutonomy); toast.success("Guardrails and service targets saved"); } catch (e) { toast.error(e instanceof Error ? e.message : "Could not save"); } finally { setBusy(false); } };
  return <div className="space-y-4">
    <div><h3 className="text-sm font-medium">Client agent guardrails</h3><p className="mt-1 text-xs text-muted-foreground">These rules override the user ladder here. Organization hard locks always win.</p></div>
    <div className="grid gap-3 sm:grid-cols-2">{(["research", "draft_create", "record_create", "send_message"] as const).map(action => <Field key={action} id={`guard-${action}`} label={action.replaceAll("_", " ")}><Select value={currentAutonomy[action] ?? "auto"} onValueChange={(value: Level) => setAutonomy(old => ({ ...old, [action]: value }))}><SelectTrigger id={`guard-${action}`} className="capitalize"><SelectValue /></SelectTrigger><SelectContent>{LEVELS.map(level => <SelectItem key={level} value={level} className="capitalize">{level.replace("_", " ")}</SelectItem>)}</SelectContent></Select></Field>)}</div>
    <div className="grid gap-3 sm:grid-cols-2"><Field id="client-send-cap" label="Daily send cap"><Input id="client-send-cap" type="number" min={0} max={10000} value={sendCap} onChange={e => setSendCap(e.target.value)} /></Field><Field id="client-credit-budget" label="Daily credit budget"><Input id="client-credit-budget" type="number" min={0} max={100000} value={creditBudget} onChange={e => setCreditBudget(e.target.value)} /></Field></div>
    <label className="flex items-center gap-2 rounded-md border border-border p-3 text-sm"><Checkbox checked={kill} onCheckedChange={v => setKill(v === true)} />Kill switch: stop all agent actions for this client</label>
    <section className="border-t border-border pt-4"><h3 className="text-sm font-medium">Service targets</h3><div className="mt-3 grid gap-3 sm:grid-cols-2"><Field id="reply-hours" label="Answer replies within (hours)"><Input id="reply-hours" type="number" min={1} max={720} value={hours} onChange={e => setHours(e.target.value)} /></Field><Field id="report-cadence" label="Report cadence"><Select value={cadence} onValueChange={v => setCadence(v === "week" ? "week" : "month")}><SelectTrigger id="report-cadence"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="week">Weekly</SelectItem><SelectItem value="month">Monthly</SelectItem></SelectContent></Select></Field></div></section>
    <Button disabled={busy} onClick={save}><ShieldCheck className="size-4" />{busy ? "Saving…" : "Save guardrails and targets"}</Button>
    {query.data?.audit.length ? <section><h3 className="text-xs font-medium">Recent changes</h3><div className="mt-2 space-y-1">{query.data.audit.slice(0, 5).map(row => <p key={row.id} className="text-xs text-muted-foreground">{new Date(row.created_at).toLocaleString()} · {row.actor_id.slice(0, 8)} changed {row.changed_fields.join(", ")}</p>)}</div></section> : null}
  </div>;
}

function Field({ id, label, children }: { id: string; label: string; children: React.ReactNode }) { return <div><Label htmlFor={id} className="capitalize">{label}</Label><div className="mt-1.5">{children}</div></div>; }

