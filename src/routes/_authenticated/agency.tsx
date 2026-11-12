import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Archive, ArrowUpRight, Briefcase, Building2, CalendarDays, Copy, MoreHorizontal, Plus, Search, Settings2, Upload, Users } from "lucide-react";
import { toast } from "sonner";
import { AppShell, useMyContext } from "@/components/app-shell";
import { LockedPage, usePlan } from "@/components/plan-gate";
import { getAgencyData, saveBranding, saveWorkspace } from "@/lib/agency.functions";
import { moveToClient, copyPersonalToClient } from "@/lib/agency-scope.functions";
import { assignClientStaff, createAgencyWithClient, getLogoUpload, listClients, saveAgencyBranding, saveClient, setClientArchived } from "@/lib/agency-clients.functions";
import { updateProfile } from "@/lib/profile.functions";
import { supabase } from "@/integrations/supabase/client";
import { canArchiveClient, canCreateClient, canEditAgencyBranding, validateLogoMeta, MOVE_PICKER_LIMIT } from "@/lib/agency-clients";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { PersonAvatar } from "@/components/person-avatar";
import { AgencyBillingPanel, AgencyOverviewPanel, ClientAllowancesPanel } from "@/components/agency-a2-panels";
import { ClientReportsPanel } from "@/components/client-reports-panel";
import { ClientOperationsPanel } from "@/components/client-operations";
import { getAgencyServiceRisks } from "@/lib/agency-sla.functions";
import { AgencyDomainCard } from "@/components/agency-domain-card";

export const Route = createFileRoute("/_authenticated/agency")({
  head: () => ({ meta: [
    { title: "Clients — Rover" },
    { name: "description", content: "Client accounts, staff, pipelines and report branding for your agency." },
    { name: "robots", content: "noindex" },
    { property: "og:title", content: "Clients — Rover" },
    { property: "og:description", content: "Client accounts, staff, pipelines and report branding for your agency." },
    { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" },
  ] }),
  component: AgencyPage,
});

type Data = Awaited<ReturnType<typeof listClients>>;
type Org = Data["orgs"][number];
type Client = Org["clients"][number];
type ServiceRisk = { spaceId: string; atRisk: boolean; reasons: string[]; overdueReplies: number; reportDue: boolean };
const DEFAULT_COLOR = "#00398C";

function AgencyPage() {
  const { can, loading } = usePlan();
  return <AppShell title="Clients" subtitle="Client accounts, staff, pipelines and report branding">
    {loading ? <Skeleton className="h-96 w-full" /> : can("agency_workflow") ? <ClientsPage /> : <LockedPage feature="agency_workflow" description="Run separate client accounts with assigned staff, scoped pipelines and branded reports." />}
  </AppShell>;
}

async function uploadLogo(orgId: string, spaceId: string | undefined, file: File) {
  const invalid = validateLogoMeta(file);
  if (invalid) throw new Error(invalid);
  const ticket = await getLogoUpload({ data: { orgId, ...(spaceId ? { spaceId } : {}), name: file.name, type: file.type, size: file.size } });
  const { error } = await supabase.storage.from("workspace-files").uploadToSignedUrl(ticket.path, ticket.token, file, { contentType: file.type });
  if (error) throw new Error("The logo could not be uploaded.");
  return ticket.path;
}

function ClientsPage() {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const { data, isLoading, error, refetch } = useQuery({ queryKey: ["agency-clients"], queryFn: () => listClients() });
  const [orgId, setOrgId] = useState<string>();
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<"active" | "archived" | "all">("active");
  const [tab, setTab] = useState<"overview" | "clients" | "billing" | "reports">("overview");
  const [createOpen, setCreateOpen] = useState(false);
  const [brandingOpen, setBrandingOpen] = useState(false);
  const [settings, setSettings] = useState<Client | null>(null);
  const org = data?.orgs.find(o => o.id === orgId) ?? data?.orgs[0];
  const risksQuery = useQuery({ queryKey: ["agency-service-risks", org?.id], enabled: Boolean(org), queryFn: () => getAgencyServiceRisks({ data: { orgId: org!.id } }) });
  const serviceRisks = (risksQuery.data ?? []) as unknown as ServiceRisk[];
  const refresh = async () => { await Promise.all([qc.invalidateQueries({ queryKey: ["agency-clients"] }), qc.invalidateQueries({ queryKey: ["agency-accounts"] })]); };
  const openAccount = async (orgId: string, spaceId: string) => { await qc.invalidateQueries({ queryKey: ["agency-accounts"] }); await navigate({ to: "/prospects", search: { account: spaceId, account_org: orgId } }); await qc.resetQueries(); };
  const clients = useMemo(() => (org?.clients ?? []).filter(c => {
    if (filter === "active" && c.archivedAt) return false;
    if (filter === "archived" && !c.archivedAt) return false;
    return c.name.toLowerCase().includes(query.trim().toLowerCase());
  }), [org, filter, query]);

  if (error) return <div role="alert" className="space-y-3"><p>Client accounts could not be loaded.</p><Button variant="outline" onClick={() => void refetch()}>Try again</Button></div>;
  if (isLoading || !data) return <Skeleton className="h-96 w-full" />;
  if (!data.orgs.length) return <SoloAgency data={data} onCreated={openAccount} />;
  if (!org) return null;
  const activeTab = org.role === "member" && !["clients", "reports"].includes(tab) ? "clients" : tab;
  return <div className="space-y-6">
    <div className="flex flex-wrap gap-2 border-b border-border pb-3" role="tablist" aria-label="Agency views">
      {["owner", "admin", "manager"].includes(org.role) && <Button variant={activeTab === "overview" ? "default" : "ghost"} role="tab" aria-selected={activeTab === "overview"} onClick={() => setTab("overview")}>Overview</Button>}
      <Button variant={activeTab === "clients" ? "default" : "ghost"} role="tab" aria-selected={activeTab === "clients"} onClick={() => setTab("clients")}>Clients</Button>
      <Button variant={activeTab === "reports" ? "default" : "ghost"} role="tab" aria-selected={activeTab === "reports"} onClick={() => setTab("reports")}>Reports</Button>
      {["owner", "admin"].includes(org.role) && <Button variant={activeTab === "billing" ? "default" : "ghost"} role="tab" aria-selected={activeTab === "billing"} onClick={() => setTab("billing")}>Rebilling</Button>}
    </div>
    {activeTab === "reports" ? <ClientReportsPanel key={org.id} orgId={org.id} role={org.role} clients={org.clients.filter(c => !c.archivedAt)} /> : activeTab === "overview" ? <AgencyOverviewPanel orgId={org.id} role={org.role} clientSources={org.clients} /> : activeTab === "billing" ? <AgencyBillingPanel orgId={org.id} clients={org.clients} /> : <>
    {["owner", "admin"].includes(org.role) && <AgencyDomainCard orgId={org.id} />}
    <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
      <Select value={org.id} onValueChange={setOrgId}><SelectTrigger aria-label="Agency" className="sm:w-72"><SelectValue /></SelectTrigger><SelectContent>{data.orgs.map(o => <SelectItem key={o.id} value={o.id}>{o.name}</SelectItem>)}</SelectContent></Select>
      <div className="relative min-w-0 flex-1"><Search className="absolute top-3 left-3 size-4 text-muted-foreground" /><Input aria-label="Search clients" placeholder="Search clients" className="pl-9" value={query} onChange={e => setQuery(e.target.value)} /></div>
      <Select value={filter} onValueChange={(v: typeof filter) => setFilter(v)}><SelectTrigger aria-label="Client archive filter" className="sm:w-36"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="active">Active</SelectItem><SelectItem value="archived">Archived</SelectItem><SelectItem value="all">All clients</SelectItem></SelectContent></Select>
      {canCreateClient(org.role) && <Button onClick={() => setCreateOpen(true)}><Plus className="size-4" />Create client</Button>}
      {canEditAgencyBranding(org.role) && <Button variant="outline" onClick={() => setBrandingOpen(true)}><Settings2 className="size-4" />Agency branding</Button>}
    </div>
    <p className="rounded-lg border border-border bg-card px-4 py-3 text-sm text-muted-foreground">The old Agency task board is retired. Client tasks now live in <Link to="/workspace" search={{ org: org.id, tab: "tasks" }} className="font-medium text-primary hover:underline">Workspace → Tasks</Link>.</p>
    {!clients.length ? <div className="surface px-6 py-16 text-center"><Briefcase className="mx-auto size-7 text-muted-foreground" /><h2 className="mt-3 font-semibold">No clients here</h2><p className="mt-1 text-sm text-muted-foreground">Create a client or change your search and archive filter.</p></div> : <div className="grid gap-4 md:grid-cols-2 2xl:grid-cols-3">{clients.map(client => <ClientCard key={client.id} client={client} org={org} risk={serviceRisks.find(r => r.spaceId === client.id)} onSettings={() => setSettings(client)} />)}</div>}
    </>}
    <ClientForm open={createOpen} onOpenChange={setCreateOpen} org={org} onSaved={async id => { await refresh(); setCreateOpen(false); await openAccount(org.id, id); }} />
    <AgencyBranding open={brandingOpen} onOpenChange={setBrandingOpen} org={org} onSaved={refresh} />
    {settings && <ClientSettings key={settings.id} client={settings} org={org} data={data} onClose={() => setSettings(null)} onChanged={refresh} onOpenAccount={openAccount} />}
  </div>;
}

function ClientCard({ client, org, risk, onSettings }: { client: Client; org: Org; risk: ServiceRisk | undefined; onSettings: () => void }) {
  return <article className="surface overflow-hidden">
    <div className="h-1.5" style={{ backgroundColor: client.color ?? org.color ?? DEFAULT_COLOR }} />
    <div className="p-5">
      <div className="flex items-start gap-3">
        {client.logoUrl ? <img src={client.logoUrl} alt={`${client.name} logo`} className="size-11 rounded-lg border border-border object-contain" /> : <span className="grid size-11 shrink-0 place-items-center rounded-lg bg-accent text-lg font-semibold text-primary">{client.name.slice(0, 1).toUpperCase()}</span>}
        <div className="min-w-0 flex-1"><div className="flex items-center gap-2"><h2 className="truncate font-semibold">{client.name}</h2>{client.archivedAt && <span className="rounded bg-secondary px-1.5 py-0.5 text-[10px] text-muted-foreground">Archived</span>}{risk?.atRisk && <span className="rounded bg-destructive/10 px-1.5 py-0.5 text-[10px] font-medium text-destructive" title={risk.reasons.join("; ")}>At risk</span>}</div>{risk?.atRisk && <p className="mt-1 text-xs text-destructive">{risk.reasons[0]}</p>}<p className="mt-1 text-xs text-muted-foreground">{client.lastActivity ? `Last activity ${new Date(client.lastActivity).toLocaleDateString()}` : "No client activity yet"}</p></div>
        {canCreateClient(org.role) && <Button variant="ghost" size="icon" aria-label={`Settings for ${client.name}`} onClick={onSettings}><MoreHorizontal className="size-4" /></Button>}
      </div>
      <dl className="mt-5 grid grid-cols-3 gap-2 text-center">
        <div className="rounded-lg bg-secondary/60 p-3"><dt className="text-xs text-muted-foreground">Prospects</dt><dd className="mt-1 text-lg font-semibold">{client.prospects}</dd></div>
        <div className="rounded-lg bg-secondary/60 p-3"><dt className="text-xs text-muted-foreground">Open deals</dt><dd className="mt-1 text-lg font-semibold">{client.openDeals}</dd></div>
        <div className="rounded-lg bg-secondary/60 p-3"><dt className="text-xs text-muted-foreground">Meetings</dt><dd className="mt-1 text-lg font-semibold">{client.meetings}{client.target !== null && <span className="text-xs font-normal text-muted-foreground"> / {client.target}</span>}</dd></div>
      </dl>
      <div className="mt-4 flex items-center justify-between gap-3"><div className="flex -space-x-1.5" aria-label={`${client.staff.length} assigned staff`}>{client.staff.map(s => <PersonAvatar key={s.id} name={s.name} url={s.avatarUrl} size="sm" className="ring-2 ring-card" />)}{!client.staff.length && <span className="text-xs text-muted-foreground">No assigned staff</span>}</div><div className="flex gap-1"><Button asChild variant="ghost" size="sm"><Link to="/prospects" search={{ account: client.id, account_org: org.id }}>Prospects</Link></Button><Button asChild variant="ghost" size="sm"><Link to="/pipeline" search={{ account: client.id, account_org: org.id }}>Pipeline</Link></Button></div></div>
    </div>
  </article>;
}

function ClientForm({ open, onOpenChange, org, onSaved }: { open: boolean; onOpenChange: (v: boolean) => void; org: Org; onSaved: (id: string) => Promise<void> }) {
  const [name, setName] = useState(""); const [color, setColor] = useState(DEFAULT_COLOR); const [target, setTarget] = useState(""); const [file, setFile] = useState<File | null>(null); const [busy, setBusy] = useState(false);
  return <Dialog open={open} onOpenChange={onOpenChange}><DialogContent className="app-theme"><DialogHeader><DialogTitle>Create client</DialogTitle><DialogDescription>A separate client account will be created and opened.</DialogDescription></DialogHeader><form className="space-y-4" onSubmit={async e => { e.preventDefault(); setBusy(true); try { const made = await saveClient({ data: { orgId: org.id, name, color, target: target ? Number(target) : null } }); let logoPath: string | undefined; if (file) logoPath = await uploadLogo(org.id, made.id, file); if (logoPath) await saveClient({ data: { id: made.id, orgId: org.id, name, color, target: target ? Number(target) : null, logoPath } }); toast.success("Client created"); await onSaved(made.id); } catch (e) { toast.error(e instanceof Error ? e.message : "Could not create client"); } finally { setBusy(false); } }}>
    <Field label="Client name" htmlFor="new-client-name"><Input id="new-client-name" value={name} onChange={e => setName(e.target.value)} required maxLength={120} /></Field>
    <div className="grid grid-cols-2 gap-3"><Field label="Colour" htmlFor="new-client-color"><Input id="new-client-color" type="color" className="h-10 p-1" value={color} onChange={e => setColor(e.target.value)} /></Field><Field label="Monthly meeting target" htmlFor="new-client-target"><Input id="new-client-target" type="number" min={0} max={10000} value={target} onChange={e => setTarget(e.target.value)} /></Field></div>
    <LogoPicker file={file} setFile={setFile} /><DialogFooter><Button disabled={busy || !name.trim()}>{busy ? "Creating…" : "Create client"}</Button></DialogFooter>
  </form></DialogContent></Dialog>;
}

function ClientSettings({ client, org, data, onClose, onChanged, onOpenAccount }: { client: Client; org: Org; data: Data; onClose: () => void; onChanged: () => Promise<void>; onOpenAccount: (orgId: string, spaceId: string) => Promise<void> }) {
  const [name, setName] = useState(client.name); const [color, setColor] = useState(client.color ?? DEFAULT_COLOR); const [target, setTarget] = useState(client.target?.toString() ?? ""); const [file, setFile] = useState<File | null>(null);
  const [assigned, setAssigned] = useState(new Set(client.staff.map(s => s.id))); const [busy, setBusy] = useState(false); const [moveOpen, setMoveOpen] = useState(false);
  const save = async () => { setBusy(true); try { const logoPath = file ? await uploadLogo(org.id, client.id, file) : undefined; await saveClient({ data: { id: client.id, orgId: org.id, name, color, target: target ? Number(target) : null, ...(logoPath ? { logoPath } : {}) } }); const before = new Set(client.staff.map(s => s.id)); await assignClientStaff({ data: { orgId: org.id, spaceId: client.id, add: [...assigned].filter(id => !before.has(id)), remove: [...before].filter(id => !assigned.has(id)) } }); await onChanged(); toast.success("Client settings saved"); onClose(); } catch (e) { toast.error(e instanceof Error ? e.message : "Could not save settings"); } finally { setBusy(false); } };
  const copy = async (kind: "offers" | "proof" | "knowledge") => { try { const r = await copyPersonalToClient({ data: { orgId: org.id, spaceId: client.id, offers: kind === "offers", proof: kind === "proof", knowledge: kind === "knowledge" } }); toast.success(`Copied ${r[kind]} new ${kind} item${r[kind] === 1 ? "" : "s"}.`); } catch (e) { toast.error(e instanceof Error ? e.message : "Could not copy"); } };
  return <Dialog open onOpenChange={onClose}><DialogContent className="app-theme max-h-[90dvh] overflow-y-auto sm:max-w-2xl"><DialogHeader><DialogTitle>{client.name} settings</DialogTitle><DialogDescription>{client.archivedAt ? "Archived clients are read-only. Restore before editing." : "Branding, staff, personal data moves and access."}</DialogDescription></DialogHeader>
    {client.archivedAt ? <Button onClick={async () => { try { await setClientArchived({ data: { orgId: org.id, spaceId: client.id, archived: false } }); await onChanged(); onClose(); toast.success("Client restored"); } catch (e) { toast.error(e instanceof Error ? e.message : "Could not restore"); } }}>Restore client</Button> : <>
      <div className="grid gap-3 sm:grid-cols-2"><Field label="Client name" htmlFor="settings-name"><Input id="settings-name" value={name} onChange={e => setName(e.target.value)} /></Field><Field label="Colour" htmlFor="settings-color"><Input id="settings-color" type="color" className="h-10 p-1" value={color} onChange={e => setColor(e.target.value)} /></Field></div>
      <Field label="Monthly meeting target" htmlFor="settings-target"><Input id="settings-target" type="number" min={0} max={10000} value={target} onChange={e => setTarget(e.target.value)} /></Field><LogoPicker file={file} setFile={setFile} existing={client.logoUrl} />
      {canEditAgencyBranding(org.role) && <ClientAllowancesPanel orgId={org.id} spaceId={client.id} />}
      <section><h3 className="text-sm font-medium">Assigned staff</h3><p className="mt-1 text-xs text-muted-foreground">Only non-guest agency members can be assigned. Changes affect access immediately.</p><div className="mt-3 grid gap-2 sm:grid-cols-2">{org.staff.map(person => <label key={person.id} className="flex items-center gap-2 rounded-lg border border-border p-2 text-sm"><Checkbox checked={assigned.has(person.id)} onCheckedChange={checked => setAssigned(old => { const next = new Set(old); if (checked) next.add(person.id); else next.delete(person.id); return next; })} /><PersonAvatar name={person.name} url={person.avatarUrl} size="xs" /><span className="min-w-0 flex-1 truncate">{person.name}</span><span className="text-xs capitalize text-muted-foreground">{person.role}</span></label>)}</div></section>
      <Button disabled={busy || !name.trim()} onClick={save}>{busy ? "Saving…" : "Save client settings"}</Button>
      <ClientOperationsPanel orgId={org.id} spaceId={client.id} />
      <section className="border-t border-border pt-4"><h3 className="text-sm font-medium">Bring your Personal work</h3><div className="mt-3 flex flex-wrap gap-2"><Button variant="outline" onClick={() => setMoveOpen(true)}>Move my prospects here</Button><Button variant="outline" onClick={() => copy("offers")}><Copy className="size-4" />Offers</Button><Button variant="outline" onClick={() => copy("proof")}><Copy className="size-4" />Proof</Button>{canEditAgencyBranding(org.role) && <Button variant="outline" onClick={() => copy("knowledge")}><Copy className="size-4" />Knowledge</Button>}</div></section>
      {canArchiveClient(org.role) && <section className="border-t border-border pt-4"><Button variant="outline" onClick={async () => { if (!window.confirm("Archive this client? Its Rover data becomes read-only.")) return; try { await setClientArchived({ data: { orgId: org.id, spaceId: client.id, archived: true } }); await onChanged(); onClose(); toast.success("Client archived"); } catch (e) { toast.error(e instanceof Error ? e.message : "Could not archive"); } }}><Archive className="size-4" />Archive client</Button></section>}
    </>}
    <MoveProspects open={moveOpen} onOpenChange={setMoveOpen} org={org} client={client} prospects={data.personalProspects} legacy={data.legacyWorkspaces} onMoved={async () => { setMoveOpen(false); await onChanged(); await onOpenAccount(org.id, client.id); }} />
  </DialogContent></Dialog>;
}

function MoveProspects({ open, onOpenChange, org, client, prospects, legacy, onMoved }: { open: boolean; onOpenChange: (v: boolean) => void; org: Org; client: Client; prospects: Data["personalProspects"]; legacy: Data["legacyWorkspaces"]; onMoved: () => Promise<void> }) {
  const [q, setQ] = useState(""); const [selected, setSelected] = useState<Set<string>>(new Set()); const [legacyId, setLegacyId] = useState(""); const [busy, setBusy] = useState(false);
  const filtered = prospects.filter(p => `${p.business_name} ${p.city ?? ""} ${p.country ?? ""}`.toLowerCase().includes(q.toLowerCase()));
  const move = async (ids: string[], legacyWorkspace?: string) => { setBusy(true); try { const r = await moveToClient({ data: legacyWorkspace ? { clientWorkspaceId: legacyWorkspace, orgId: org.id, spaceId: client.id } : { prospectIds: ids, orgId: org.id, spaceId: client.id } }); toast.success(`Moved ${r.moved} prospect${r.moved === 1 ? "" : "s"}${r.already ? `; ${r.already} already there` : ""}.`); await onMoved(); } catch (e) { toast.error(e instanceof Error ? e.message : "Could not move prospects"); } finally { setBusy(false); } };
  return <Dialog open={open} onOpenChange={onOpenChange}><DialogContent className="app-theme max-h-[85dvh] overflow-y-auto sm:max-w-2xl"><DialogHeader><DialogTitle>Move work to {client.name}</DialogTitle><DialogDescription>Only your Personal prospects move. Their linked research, outreach and activities move in the same transaction.</DialogDescription></DialogHeader>
    <Input aria-label="Search personal prospects" placeholder="Search your Personal prospects" value={q} onChange={e => setQ(e.target.value)} /><div className="max-h-72 space-y-1 overflow-y-auto">{filtered.map(p => <label key={p.id} className="flex items-center gap-3 rounded-md p-2 text-sm hover:bg-secondary"><Checkbox disabled={!selected.has(p.id) && selected.size >= MOVE_PICKER_LIMIT} checked={selected.has(p.id)} onCheckedChange={checked => setSelected(old => { const next = new Set(old); if (checked) next.add(p.id); else next.delete(p.id); return next; })} /><span className="min-w-0 flex-1 truncate">{p.business_name}</span><span className="text-xs text-muted-foreground">{[p.city, p.country].filter(Boolean).join(", ")}</span></label>)}{!filtered.length && <p className="py-8 text-center text-sm text-muted-foreground">No matching Personal prospects.</p>}</div>
    <Button disabled={busy || !selected.size} onClick={() => move([...selected])}>{busy ? "Moving…" : `Move ${selected.size} prospect${selected.size === 1 ? "" : "s"}`}</Button>
    {legacy.length > 0 && <section className="border-t border-border pt-4"><h3 className="text-sm font-medium">Move an old Agency client workspace</h3><p className="mt-1 text-xs text-muted-foreground">Copies its old tasks into Workspace and makes the old workspace read-only. Nobody is invited.</p><div className="mt-3 flex flex-col gap-2 sm:flex-row"><Select value={legacyId} onValueChange={setLegacyId}><SelectTrigger aria-label="Old Agency client workspace"><SelectValue placeholder="Choose an old client workspace" /></SelectTrigger><SelectContent>{legacy.map(w => <SelectItem key={w.id} value={w.id}>{w.name}{w.moved_at ? " (moved)" : ""}</SelectItem>)}</SelectContent></Select><Button variant="outline" disabled={busy || !legacyId} onClick={() => move([], legacyId)}>Move old workspace</Button></div></section>}
  </DialogContent></Dialog>;
}

function AgencyBranding({ open, onOpenChange, org, onSaved }: { open: boolean; onOpenChange: (v: boolean) => void; org: Org; onSaved: () => Promise<void> }) {
  const [name, setName] = useState(org.name); const [color, setColor] = useState(org.color ?? DEFAULT_COLOR); const [file, setFile] = useState<File | null>(null); const [busy, setBusy] = useState(false);
  const previewLogo = useMemo(() => file ? URL.createObjectURL(file) : null, [file]);
  useEffect(() => () => { if (previewLogo) URL.revokeObjectURL(previewLogo); }, [previewLogo]);
  return <Dialog open={open} onOpenChange={onOpenChange}><DialogContent className="app-theme"><DialogHeader><DialogTitle>Agency branding</DialogTitle><DialogDescription>Client reports use client branding first, then these agency defaults, then your profile branding.</DialogDescription></DialogHeader><form className="space-y-4" onSubmit={async e => { e.preventDefault(); setBusy(true); try { const logoPath = file ? await uploadLogo(org.id, undefined, file) : undefined; await saveAgencyBranding({ data: { orgId: org.id, name, color, ...(logoPath ? { logoPath } : {}) } }); await onSaved(); onOpenChange(false); toast.success("Agency branding saved"); } catch (e) { toast.error(e instanceof Error ? e.message : "Could not save branding"); } finally { setBusy(false); } }}><Field label="Agency name" htmlFor="agency-brand-name"><Input id="agency-brand-name" value={name} onChange={e => setName(e.target.value)} /></Field><Field label="Agency colour" htmlFor="agency-brand-color"><Input id="agency-brand-color" type="color" className="h-10 p-1" value={color} onChange={e => setColor(e.target.value)} /></Field><LogoPicker file={file} setFile={setFile} existing={org.logoUrl} /><BrandPreview name={name} color={color} logo={previewLogo ?? org.logoUrl} /><DialogFooter><Button disabled={busy || !name.trim()}>{busy ? "Saving…" : "Save branding"}</Button></DialogFooter></form></DialogContent></Dialog>;
}

function SoloAgency({ data, onCreated }: { data: Data; onCreated: (orgId: string, spaceId: string) => Promise<void> }) {
  const legacy = useQuery({ queryKey: ["agency"], queryFn: () => getAgencyData() });
  const [open, setOpen] = useState(false); const [name, setName] = useState("");
  return <div className="space-y-6"><section className="surface flex flex-col gap-4 p-6 sm:flex-row sm:items-center sm:justify-between"><div><Building2 className="size-6 text-primary" /><h2 className="mt-3 text-lg font-semibold">Run Rover for your clients</h2><p className="mt-1 max-w-xl text-sm text-muted-foreground">Create an agency workspace and your first client. You'll become the agency owner.</p></div><Button onClick={() => setOpen(true)}><Plus className="size-4" />Create an agency workspace</Button></section>
    <section><h2 className="text-lg font-semibold">Your simple Agency workspaces</h2><form className="surface mt-3 flex flex-col gap-2 p-4 sm:flex-row" onSubmit={async e => { e.preventDefault(); try { await saveWorkspace({ data: { name } }); setName(""); await legacy.refetch(); toast.success("Client workspace added"); } catch (e) { toast.error(e instanceof Error ? e.message : "Could not add client"); } }}><Input aria-label="New legacy client" placeholder="New client workspace" value={name} onChange={e => setName(e.target.value)} /><Button disabled={!name.trim()}>Add client</Button></form><div className="mt-4 grid gap-4 md:grid-cols-2">{legacy.data?.workspaces.map(w => <article key={w.id} className="surface p-5"><h3 className="font-semibold">{w.name}</h3><p className="mt-1 text-sm text-muted-foreground">{legacy.data?.prospects.filter(p => p.workspace_id === w.id).length ?? 0} prospects</p><Link to="/pipeline" search={{ workspace: w.id }} className="mt-3 inline-flex items-center gap-1 text-sm text-primary">Open pipeline <ArrowUpRight className="size-3.5" /></Link></article>)}</div></section><SoloBranding /><p className="text-sm text-muted-foreground">The old Agency task board is retired. Use Workspace → Tasks for shared client work.</p>
    <Dialog open={open} onOpenChange={setOpen}><DialogContent className="app-theme"><DialogHeader><DialogTitle>Create your agency and first client</DialogTitle></DialogHeader><SoloCreate onCreated={onCreated} close={() => setOpen(false)} /></DialogContent></Dialog>
  </div>;
}

function SoloCreate({ onCreated, close }: { onCreated: (orgId: string, spaceId: string) => Promise<void>; close: () => void }) {
  const [agencyName, setAgencyName] = useState(""); const [clientName, setClientName] = useState(""); const [file, setFile] = useState<File | null>(null); const [busy, setBusy] = useState(false);
  return <form className="space-y-4" onSubmit={async e => { e.preventDefault(); setBusy(true); try { const made = await createAgencyWithClient({ data: { agencyName, clientName, color: DEFAULT_COLOR, target: null } }); if (file) { const logoPath = await uploadLogo(made.orgId, made.spaceId, file); await saveClient({ data: { id: made.spaceId, orgId: made.orgId, name: clientName, color: DEFAULT_COLOR, target: null, logoPath } }); } toast.success("Agency and first client created"); close(); await onCreated(made.orgId, made.spaceId); } catch (e) { toast.error(e instanceof Error ? e.message : "Could not create your agency"); } finally { setBusy(false); } }}><Field label="Agency name" htmlFor="solo-agency-name"><Input id="solo-agency-name" value={agencyName} onChange={e => setAgencyName(e.target.value)} required /></Field><Field label="First client" htmlFor="solo-client-name"><Input id="solo-client-name" value={clientName} onChange={e => setClientName(e.target.value)} required /></Field><LogoPicker file={file} setFile={setFile} /><Button disabled={busy || !agencyName.trim() || !clientName.trim()}>{busy ? "Creating…" : "Create agency and client"}</Button></form>;
}

function SoloBranding() {
  const qc = useQueryClient(); const { data: me } = useMyContext(); const [name, setName] = useState(""); const [color, setColor] = useState(DEFAULT_COLOR); const [logo, setLogo] = useState("");
  useEffect(() => { setName(me?.profile?.agency_name ?? ""); setColor(me?.profile?.brand_color ?? DEFAULT_COLOR); setLogo(me?.profile?.brand_logo_url ?? ""); }, [me?.profile]);
  return <form className="surface max-w-xl space-y-3 p-5" onSubmit={async e => { e.preventDefault(); await Promise.all([updateProfile({ data: { agency_name: name } }), saveBranding({ data: { brand_color: color, brand_logo_url: logo || null } })]); await qc.invalidateQueries({ queryKey: ["me"] }); toast.success("Branding saved"); }}><h2 className="font-semibold">Your report branding</h2><Field label="Agency name" htmlFor="solo-brand-name"><Input id="solo-brand-name" value={name} onChange={e => setName(e.target.value)} /></Field><Field label="Logo link" htmlFor="solo-brand-logo"><Input id="solo-brand-logo" type="url" placeholder="https://…" value={logo} onChange={e => setLogo(e.target.value)} /></Field><Field label="Brand colour" htmlFor="solo-brand-color"><Input id="solo-brand-color" type="color" className="h-10 p-1" value={color} onChange={e => setColor(e.target.value)} /></Field><BrandPreview name={name} color={color} logo={logo || null} /><Button>Save branding</Button></form>;
}

function BrandPreview({ name, color, logo }: { name: string; color: string; logo: string | null }) { return <div className="rounded-lg border border-border p-4"><div className="flex items-center justify-between border-b-4 pb-3" style={{ borderColor: color }}>{logo ? <img src={logo} alt="" className="h-8 max-w-32 object-contain" /> : <span className="text-xs text-muted-foreground">Your logo</span>}<span className="text-sm font-semibold" style={{ color }}>{name || "Your agency"}</span></div><p className="mt-3 text-sm font-medium">Opportunity report</p><p className="mt-1 text-xs text-muted-foreground">Prepared by {name || "your agency"}</p></div>; }
function LogoPicker({ file, setFile, existing }: { file: File | null; setFile: (f: File | null) => void; existing?: string | null }) { return <div><span className="text-sm font-medium">Logo</span>{existing && <img src={existing} alt="Current logo" className="mt-2 h-10 max-w-40 object-contain" />}<label className="mt-2 flex cursor-pointer items-center gap-2 rounded-lg border border-dashed border-border p-3 text-sm text-muted-foreground"><Upload className="size-4" /><span className="min-w-0 flex-1 truncate">{file?.name ?? "PNG, JPEG or WebP · up to 2 MB"}</span><input className="sr-only" type="file" accept="image/png,image/jpeg,image/webp" onChange={e => { const f = e.target.files?.[0] ?? null; const invalid = f ? validateLogoMeta(f) : null; if (invalid) { toast.error(invalid); e.target.value = ""; return; } setFile(f); }} /></label></div>; }
function Field({ label, htmlFor, children }: { label: string; htmlFor: string; children: React.ReactNode }) { return <div><Label htmlFor={htmlFor}>{label}</Label><div className="mt-1.5">{children}</div></div>; }
