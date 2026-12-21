import { createFileRoute, Link, useNavigate, useRouterState } from "@tanstack/react-router";
import { z } from "zod";
import { useEffect, useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, ArrowRight, ArrowUpRight, BookmarkPlus, Download, FileSpreadsheet, Lock, Plus, Search, Sparkles, Star, Users } from "lucide-react";
import { toast } from "sonner";
import { usePlan } from "@/components/plan-gate";
import { toggleStar } from "@/lib/agency.functions";
import { exportCsv, exportXlsx } from "@/lib/export-sheets";
import { exportPipelineCsv } from "@/lib/crm.functions";
import { CsvImport } from "@/components/csv-import";
import { ClientShareButton } from "@/components/client-share-button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { formatDistanceToNow } from "date-fns";
import { AppShell, useMyContext } from "@/components/app-shell";
import { EmptyState, ScoreBadge, StatusBadge } from "@/components/data-bits";
import { listProspectIndustries, listProspectPage } from "@/lib/prospect-list.functions";
import { AccountDenied, useAccountScope } from "@/lib/account-scope";
import { nextAction } from "@/lib/next-action";
import { STATUSES, type ProspectStatus } from "@/lib/prospectiq";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { PROSPECT_PAGE_SIZE, PROSPECT_SORTS, updateProspectSearch, type ProspectSort } from "@/lib/prospect-list";
import { BUILT_IN_VIEWS, builtInViewFilters, viewFiltersSchema } from "@/lib/prospect-views";
import { deleteProspectView, listProspectViews, saveProspectView } from "@/lib/prospect-views.functions";
import { listWorkspacePeople } from "@/lib/profiles.functions";
import { listProspectFields } from "@/lib/prospect-fields.functions";
import { tryParseCustomFilter } from "@/lib/prospect-fields";
import { ProspectFieldsManager } from "@/components/prospect-fields-manager";
import { startProspectBulkJob } from "@/lib/prospect-bulk.functions";
import { ProspectBulkJobs } from "@/components/prospect-bulk-jobs";

const searchSchema = z.object({
  account: z.string().uuid().optional().catch(undefined),
  account_org: z.string().uuid().optional().catch(undefined),
  q: z.string().optional().catch(""),
  stage: z.string().optional().catch(""),
  priority: z.string().optional().catch(""),
  industry: z.string().optional().catch(""),
  starred: z.boolean().optional().catch(undefined),
  minScore: z.coerce.number().optional().catch(undefined),
  maxScore: z.coerce.number().optional().catch(undefined),
  hasContact: z.enum(["yes", "no"]).optional().catch(undefined),
  activityBefore: z.string().date().optional().catch(undefined),
  activityAfter: z.string().date().optional().catch(undefined),
  sort: z.enum(PROSPECT_SORTS).optional().catch("newest"),
  cursor: z.string().optional().catch(undefined),
  view: z.string().max(80).optional().catch(undefined),
  assignee: z.string().max(40).optional().catch(undefined),
  notContacted: z.boolean().optional().catch(undefined),
  noReplyDays: z.coerce.number().optional().catch(undefined),
  tags: z.string().optional().catch(undefined),
  customField: z.string().uuid().optional().catch(undefined),
  customValue: z.string().optional().catch(undefined),
});

const EMPTY_VIEW_FILTERS = {
  q: undefined, stage: undefined, priority: undefined, industry: undefined, starred: undefined,
  minScore: undefined, maxScore: undefined, hasContact: undefined, activityBefore: undefined,
  activityAfter: undefined, assignee: undefined, notContacted: undefined, noReplyDays: undefined,
  tags: undefined, customField: undefined, customValue: undefined, sort: "newest", cursor: undefined,
};

export const Route = createFileRoute("/_authenticated/prospects/")({
  validateSearch: searchSchema,
  head: () => ({
    meta: [
      { title: "Prospects — Rover" },
      { name: "description", content: "Search, filter and manage every prospect with fast server-side pages." },
      { name: "robots", content: "noindex" },
      { property: "og:title", content: "Prospects — Rover" },
      { property: "og:description", content: "Search, filter and manage every prospect with fast server-side pages." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: ProspectsPage,
});

function ProspectsPage() {
  const acct = useAccountScope();
  const scope = acct.scope;
  const search = Route.useSearch();
  const navigate = useNavigate();
  const locationSearch = useRouterState({ select: (state) => state.location.search as Record<string, unknown> });
  const navigationPending = useRouterState({ select: (state) => state.isLoading });
  const searchQuery = typeof locationSearch["q"] === "string" ? locationSearch["q"] : "";
  const [cursorHistory, setCursorHistory] = useState<string[]>([]);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [viewDialog, setViewDialog] = useState(false);
  const [viewName, setViewName] = useState("");
  const [sharedView, setSharedView] = useState(false);
  const [visibleFields, setVisibleFields] = useState<string[]>([]);
  const [roundStaff, setRoundStaff] = useState<string[]>([]);
  const [roundOpen, setRoundOpen] = useState(false);
  const { data: me } = useMyContext();
  const { can } = usePlan();
  const queryClient = useQueryClient();
  const { data: accountFields } = useQuery({ queryKey: ["prospect-fields", scope], queryFn: () => listProspectFields({ data: { scope } }), enabled: acct.ready, retry: false });
  const request = useMemo(() => ({
    scope,
    q: searchQuery,
    stage: search.stage ?? "",
    priority: search.priority ?? "",
    industry: search.industry ?? "",
    starred: search.starred ?? null,
    minScore: search.minScore ?? null,
    maxScore: search.maxScore ?? null,
    hasContact: search.hasContact ? search.hasContact === "yes" : null,
    activityBefore: search.activityBefore ? `${search.activityBefore}T00:00:00.000Z` : null,
    activityAfter: search.activityAfter ? `${search.activityAfter}T00:00:00.000Z` : null,
    sort: (search.sort ?? "newest") as ProspectSort,
    cursor: search.cursor ?? null,
    limit: PROSPECT_PAGE_SIZE,
    assignee: search.assignee === "me" ? me?.profile?.id ?? null : search.assignee ?? null,
    notContacted: search.notContacted ?? false,
    noReplyDays: search.noReplyDays ?? null,
    tags: search.tags ? [search.tags] : null,
    custom: tryParseCustomFilter(search.customField ?? "", search.customValue ?? "", accountFields?.definitions ?? []),
  }), [scope, searchQuery, search, me?.profile?.id, accountFields]);
  const baseKey = JSON.stringify({ ...request, cursor: null });
  useEffect(() => { setCursorHistory([]); setSelected(new Set()); }, [baseKey]);
  const { data, isLoading, isFetching, error: loadError } = useQuery({
    queryKey: ["prospect-page", acct.key, request],
    queryFn: () => listProspectPage({ data: request }),
    enabled: acct.ready,
    retry: false,
    placeholderData: (previous) => previous,
  });
  const { data: industries } = useQuery({
    queryKey: ["prospect-industries", acct.key],
    queryFn: () => listProspectIndustries({ data: { scope } }),
    enabled: acct.ready,
    retry: false,
  });
  const { data: savedViews } = useQuery({
    queryKey: ["prospect-views", acct.key],
    queryFn: () => listProspectViews({ data: { scope } }),
    enabled: acct.ready,
    retry: false,
  });
  const { data: people } = useQuery({ queryKey: ["prospect-staff", scope?.orgId], queryFn: () => listWorkspacePeople({ data: { orgId: scope!.orgId } }), enabled: Boolean(scope && acct.ready), retry: false });
  const staff = useMemo(() => (people ?? []).filter((person) => !person.is_guest && (["owner", "admin"].includes(person.role) || person.spaceIds.includes(scope?.spaceId ?? ""))), [people, scope?.spaceId]);
  const staffName = (id: string | null) => id === me?.profile?.id ? "You" : staff.find((person) => person.id === id)?.name ?? (id ? "Former staff" : "Unassigned");
  const rows = useMemo(() => data?.items ?? [], [data]);
  const upsell = (what: string, tier: string) => toast(`${what} is available on ${tier} and above`, { action: { label: "See plans", onClick: () => (window.location.href = "/pricing") } });

  function update(patch: Record<string, unknown>, keepCursor = false) {
    if (!keepCursor) setCursorHistory([]);
    void navigate({ to: "/prospects", search: (previous) => updateProspectSearch(previous, patch, keepCursor) as never, replace: true });
  }
  function goNext() {
    if (!data?.nextCursor) return;
    setCursorHistory((history) => [...history, search.cursor ?? ""]);
    update({ cursor: data.nextCursor }, true);
  }
  function goPrevious() {
    const target = cursorHistory.at(-1);
    if (target === undefined) return;
    setCursorHistory((history) => history.slice(0, -1));
    update({ cursor: target || undefined }, true);
  }
  function applyView(value: string) {
    if (value === "custom") { update({ view: undefined }); return; }
    const builtIn = builtInViewFilters(value);
    const saved = savedViews?.find((view) => view.id === value);
    const filters = builtIn ?? (saved ? viewFiltersSchema.parse(saved.filters) : null);
    if (!filters) return;
    update({ ...EMPTY_VIEW_FILTERS, ...filters, view: value });
  }
  const currentViewFilters = viewFiltersSchema.parse({
    q: searchQuery || undefined, stage: search.stage || undefined, priority: search.priority || undefined,
    industry: search.industry || undefined, starred: search.starred, minScore: search.minScore,
    maxScore: search.maxScore, hasContact: search.hasContact, activityBefore: search.activityBefore,
    activityAfter: search.activityAfter, sort: search.sort ?? "newest", assignee: search.assignee,
    notContacted: search.notContacted, noReplyDays: search.noReplyDays,
    tags: search.tags ? [search.tags] : undefined, customField: search.customField, customValue: search.customValue,
  });
  async function saveCurrentView() {
    try {
      const row = await saveProspectView({ data: { name: viewName, filters: currentViewFilters, shared: sharedView, scope } });
      await queryClient.invalidateQueries({ queryKey: ["prospect-views"] });
      setViewDialog(false); setViewName("");
      update({ view: row.id });
      toast.success("View saved");
    } catch (error) { toast.error(error instanceof Error ? error.message : "Could not save this view."); }
  }
  async function removeCurrentView() {
    if (!search.view || !savedViews?.some((view) => view.id === search.view)) return;
    await deleteProspectView({ data: { id: search.view, scope } });
    await queryClient.invalidateQueries({ queryKey: ["prospect-views"] });
    update({ view: undefined });
    toast.success("View deleted");
  }
  async function star(id: string, starred: boolean) {
    if (!can("star_prospects")) { upsell("Starring prospects", "Starter"); return; }
    await toggleStar({ data: { id, starred } });
    await queryClient.invalidateQueries({ queryKey: ["prospect-page"] });
  }
  async function startBulk(kind: "analyze" | "assign" | "tag" | "stage" | "move" | "delete", extra: { staffIds?: string[]; tags?: string[]; status?: ProspectStatus; target?: typeof scope } = {}) {
    const job = await startProspectBulkJob({ data: { prospectIds: [...selected], kind, scope, requestKey: crypto.randomUUID(), ...extra } });
    await Promise.all([queryClient.invalidateQueries({ queryKey: ["prospect-bulk-jobs"] }), queryClient.invalidateQueries({ queryKey: ["prospect-page"] }), queryClient.invalidateQueries({ queryKey: ["me"] })]);
    toast.success(`${job.processed}/${job.total} processed. The rest continues in the background.`);
    setSelected(new Set());
  }
  async function analyzeSelected() {
    setBusy(true);
    try { await startBulk("analyze"); }
    catch (error) { toast.error(error instanceof Error ? error.message : "Could not start analysis."); }
    finally { setBusy(false); }
  }
  async function assignSelected(staffIds: string[]) {
    if (!selected.size) return;
    setBusy(true);
    try {
      await startBulk("assign", { staffIds });
      await queryClient.invalidateQueries({ queryKey: ["prospect-page"] });
      setRoundOpen(false); setRoundStaff([]); setSelected(new Set());
    } catch (error) { toast.error(error instanceof Error ? error.message : "Could not assign these prospects."); }
    finally { setBusy(false); }
  }
  async function moveSelected(status: ProspectStatus) {
    setBusy(true);
    try { await startBulk("stage", { status }); }
    catch (error) { toast.error(error instanceof Error ? error.message : "Could not start this stage change."); }
    finally { setBusy(false); }
  }
  async function tagSelected(tag: string) {
    setBusy(true);
    try { await startBulk("tag", { tags: [tag] }); }
    catch (error) { toast.error(error instanceof Error ? error.message : "Could not start tagging."); }
    finally { setBusy(false); }
  }
  async function deleteSelected() {
    if (!window.confirm(`Delete ${selected.size} prospects? Finished deletions cannot be undone.`)) return;
    setBusy(true);
    try { await startBulk("delete"); }
    catch (error) { toast.error(error instanceof Error ? error.message : "Could not start deletion."); }
    finally { setBusy(false); }
  }
  async function moveAccount(target: string) {
    if (selected.size > 500) { toast.error("Move up to 500 prospects at a time."); return; }
    setBusy(true);
    try {
      if (target === "personal") {
        await startBulk("move", { target: null });
      } else {
        const a = acct.accounts.find((x) => x.spaceId === target);
        if (!a) return;
        await startBulk("move", { target: { orgId: a.orgId, spaceId: a.spaceId } });
      }
      await queryClient.invalidateQueries({ queryKey: ["prospect-page"] });
    } catch (e) { toast.error(e instanceof Error ? e.message : "Could not move these prospects."); }
    finally { setBusy(false); }
  }
  const moveTargets = scope
    ? (["owner", "admin"].includes(acct.account?.role ?? "") ? [{ value: "personal", label: "Back to creator (personal)" }] : [])
    : acct.accounts.filter((a) => ["owner", "admin", "manager"].includes(a.role)).map((a) => ({ value: a.spaceId, label: `${a.orgName} · ${a.name}` }));

  return (
    <AppShell
      title="Prospects"
      subtitle={`${isFetching || navigationPending ? "Updating results…" : `${data?.total ?? 0} businesses in this account`} · 50 per page`}
      actions={<>
        {scope && <ClientShareButton orgId={scope.orgId} spaceId={scope.spaceId} ids={[...selected]} kind="leads" />}
        {!acct.scope && <CsvImport enabled={can("sheet_export")} onLocked={() => upsell("CSV import", "Pro")} />}
        <DropdownMenu>
          <DropdownMenuTrigger asChild><Button variant="outline" size="sm" disabled={!rows.length}>{can("sheet_export") ? <Download className="size-4" /> : <Lock className="size-4" />} Export</Button></DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem onSelect={() => (can("sheet_export") ? exportXlsx(rows) : upsell("Excel export", "Pro"))}><FileSpreadsheet className="size-4" /> Excel (.xlsx)</DropdownMenuItem>
            <DropdownMenuItem onSelect={() => (can("sheet_export") ? exportCsv(rows) : upsell("Google Sheets export", "Pro"))}><FileSpreadsheet className="size-4" /> Google Sheets (.csv)</DropdownMenuItem>
            {!acct.scope && <DropdownMenuItem onSelect={async () => {
              if (!can("sheet_export")) { upsell("Full pipeline export", "Pro"); return; }
              try {
                const { csv } = await exportPipelineCsv();
                const url = URL.createObjectURL(new Blob(["\uFEFF" + csv], { type: "text/csv" }));
                Object.assign(document.createElement("a"), { href: url, download: "rover-pipeline.csv" }).click();
                URL.revokeObjectURL(url);
              } catch { toast.error("Export failed"); }
            }}><FileSpreadsheet className="size-4" /> Full pipeline with contacts & deals (.csv)</DropdownMenuItem>}
          </DropdownMenuContent>
        </DropdownMenu>
        <Button asChild variant="outline" size="sm"><Link to="/prospects/duplicates">Possible duplicates</Link></Button>
        <Button asChild size="sm"><Link to="/prospects/new"><Plus className="size-4" /> Add Prospect</Link></Button>
      </>}
    >
      <ProspectBulkJobs scope={scope} />
      <div className="surface mb-4 flex flex-col gap-3 p-4">
        <div className="flex flex-wrap items-center gap-2">
          <Select value={search.view ?? "custom"} onValueChange={applyView}>
            <SelectTrigger className="h-10 w-full sm:w-64" aria-label="Saved view"><SelectValue placeholder="Choose a view" /></SelectTrigger>
            <SelectContent>
              <SelectItem value="custom">Custom filters</SelectItem>
              {BUILT_IN_VIEWS.map((view) => <SelectItem key={view.id} value={view.id}>{view.name}</SelectItem>)}
              {(savedViews ?? []).map((view) => <SelectItem key={view.id} value={view.id}>{view.name}</SelectItem>)}
            </SelectContent>
          </Select>
          <Dialog open={viewDialog} onOpenChange={setViewDialog}>
            <DialogTrigger asChild><Button variant="outline" size="sm"><BookmarkPlus className="size-4" /> Save view</Button></DialogTrigger>
            <DialogContent>
              <DialogHeader><DialogTitle>Save these filters</DialogTitle><DialogDescription>{scope ? "Keep this view private, or share it with staff if you manage this client." : "This view is private to you."}</DialogDescription></DialogHeader>
              <Input aria-label="View name" placeholder="e.g. Dhaka restaurants" value={viewName} onChange={(event) => setViewName(event.target.value)} maxLength={80} />
              {scope && ["owner", "admin", "manager"].includes(acct.account?.role ?? "") && <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={sharedView} onChange={(event) => setSharedView(event.target.checked)} />Share with client staff</label>}
              <DialogFooter><Button onClick={saveCurrentView} disabled={!viewName.trim()}>Save view</Button></DialogFooter>
            </DialogContent>
          </Dialog>
          {savedViews?.some((view) => view.id === search.view && (!view.shared ? view.user_id === me?.profile?.id : ["owner", "admin", "manager"].includes(acct.account?.role ?? ""))) && <Button variant="ghost" size="sm" onClick={removeCurrentView}>Delete view</Button>}
        </div>
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
            <Input aria-label="Search prospects" placeholder="Search by name, city or website" className="h-11 pl-9" value={searchQuery} onChange={(e) => update({ q: e.target.value })} />
          </div>
          <Button variant={search.starred ? "default" : "outline"} className="h-11" onClick={() => update({ starred: search.starred ? undefined : true })}><Star className={search.starred ? "size-4 fill-current" : "size-4"} /> Starred · {data?.counts.starred ?? 0}</Button>
          <Select value={search.sort ?? "newest"} onValueChange={(sort) => update({ sort })}>
            <SelectTrigger className="h-11 lg:w-48" aria-label="Sort"><SelectValue /></SelectTrigger>
            <SelectContent><SelectItem value="newest">Newest</SelectItem><SelectItem value="score">Highest score</SelectItem><SelectItem value="fit">Highest Fit estimate</SelectItem><SelectItem value="timing">Highest Timing estimate</SelectItem><SelectItem value="name">Name A–Z</SelectItem><SelectItem value="activity">Last activity</SelectItem><SelectItem value="due">Next action due</SelectItem></SelectContent>
          </Select>
        </div>
        <div className="grid grid-cols-2 gap-2 md:grid-cols-3 xl:grid-cols-7">
          <Filter label="Stage" value={search.stage ?? ""} onChange={(stage) => update({ stage })} options={STATUSES.map((value) => ({ value, label: `${value} · ${data?.counts.stages[value] ?? 0}` }))} />
          <Filter label="Priority" value={search.priority ?? ""} onChange={(priority) => update({ priority })} options={["High", "Medium", "Low"].map((value) => ({ value, label: `${value} · ${data?.counts.priorities[value] ?? 0}` }))} />
          <Filter label="Industry" value={search.industry ?? ""} onChange={(industry) => update({ industry })} options={(industries ?? []).map((value) => ({ value, label: `${value} · ${data?.counts.industries[value] ?? 0}` }))} />
          {scope && <Filter label="Assignee" value={search.assignee ?? ""} onChange={(assignee) => update({ assignee: assignee || undefined })} options={staff.map((person) => ({ value: person.id, label: `${person.name} · ${data?.counts.assignees[person.id] ?? 0}` }))} />}
          <Filter label="Tag" value={search.tags ?? ""} onChange={(tags) => update({ tags: tags || undefined })} options={(accountFields?.tags ?? []).map((tag) => ({ value: tag.name, label: `${tag.name} · ${data?.counts.tags[tag.name] ?? 0}` }))} />
          <Filter label="Contact" value={search.hasContact ?? ""} onChange={(value) => update({ hasContact: value || undefined })} options={[{ value: "yes", label: `Has contact · ${data?.counts.withContact ?? 0}` }, { value: "no", label: "No contact" }]} />
          <Input aria-label="Minimum score" type="number" min={0} max={100} placeholder="Min score" className="h-11" value={search.minScore ?? ""} onChange={(e) => update({ minScore: e.target.value || undefined })} />
          <Input aria-label="Maximum score" type="number" min={0} max={100} placeholder="Max score" className="h-11" value={search.maxScore ?? ""} onChange={(e) => update({ maxScore: e.target.value || undefined })} />
        </div>
        <details className="text-sm"><summary className="cursor-pointer font-medium text-muted-foreground">Custom field filter</summary><div className="mt-3 grid gap-2 sm:grid-cols-2"><Select value={search.customField ?? "none"} onValueChange={(customField) => update({ customField: customField === "none" ? undefined : customField, customValue: undefined })}><SelectTrigger aria-label="Custom filter field"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="none">Choose a custom field</SelectItem>{(accountFields?.definitions ?? []).map((field) => <SelectItem key={field.id} value={field.id}>{field.name}</SelectItem>)}</SelectContent></Select><Input aria-label="Custom filter value" placeholder="Exact value" value={search.customValue ?? ""} onChange={(event) => update({ customValue: event.target.value || undefined })} disabled={!search.customField} /></div></details>
        <details className="text-sm"><summary className="cursor-pointer font-medium text-muted-foreground">Tags, custom fields & optional columns</summary><div className="mt-3"><ProspectFieldsManager scope={scope} role={acct.account?.role ?? null} /><div className="mt-3 flex flex-wrap gap-3 border-t border-border pt-3">{(accountFields?.definitions ?? []).map((field) => <label key={field.id} className="flex items-center gap-1.5 text-xs"><input type="checkbox" checked={visibleFields.includes(field.id)} onChange={(event) => setVisibleFields((current) => event.target.checked ? [...current, field.id] : current.filter((id) => id !== field.id))} />Show {field.name} column</label>)}</div></div></details>
        <details className="text-sm">
          <summary className="cursor-pointer font-medium text-muted-foreground">Activity date filters</summary>
          <div className="mt-3 grid gap-2 sm:grid-cols-2">
            <label className="text-xs text-muted-foreground">Last activity after<Input aria-label="Last activity after" type="date" className="mt-1" value={search.activityAfter ?? ""} onChange={(e) => update({ activityAfter: e.target.value || undefined })} /></label>
            <label className="text-xs text-muted-foreground">Last activity before<Input aria-label="Last activity before" type="date" className="mt-1" value={search.activityBefore ?? ""} onChange={(e) => update({ activityBefore: e.target.value || undefined })} /></label>
          </div>
        </details>
      </div>

      {selected.size > 0 && <div className="surface mb-4 flex flex-wrap items-center gap-2 p-3 text-sm"><span className="mr-2 font-medium">{selected.size} selected</span><Button size="sm" disabled={busy} onClick={analyzeSelected}><Sparkles className="size-4" /> Analyze · up to {selected.size} credits</Button>{scope && <><Select onValueChange={(value) => assignSelected([value])} disabled={busy}><SelectTrigger className="h-9 w-44" aria-label="Assign selected"><SelectValue placeholder="Assign to staff" /></SelectTrigger><SelectContent>{staff.map((person) => <SelectItem key={person.id} value={person.id}>{person.name}</SelectItem>)}</SelectContent></Select><Dialog open={roundOpen} onOpenChange={setRoundOpen}><DialogTrigger asChild><Button variant="outline" size="sm" disabled={busy || !staff.length}>Round-robin</Button></DialogTrigger><DialogContent><DialogHeader><DialogTitle>Round-robin assignment</DialogTitle><DialogDescription>Chosen staff receive alternating prospects in database order.</DialogDescription></DialogHeader><div className="space-y-3">{staff.map((person) => <label key={person.id} className="flex items-center gap-2 text-sm"><input type="checkbox" checked={roundStaff.includes(person.id)} onChange={(event) => setRoundStaff((current) => event.target.checked ? [...current, person.id] : current.filter((id) => id !== person.id))} />{person.name}</label>)}</div><DialogFooter><Button disabled={!roundStaff.length || busy} onClick={() => assignSelected(roundStaff)}>Assign {selected.size} prospects</Button></DialogFooter></DialogContent></Dialog></>}<Select onValueChange={(value) => moveSelected(value as ProspectStatus)} disabled={busy}><SelectTrigger className="h-9 w-44" aria-label="Move selected to stage"><SelectValue placeholder="Move to stage" /></SelectTrigger><SelectContent>{STATUSES.map((s) => <SelectItem key={s} value={s}>{s}</SelectItem>)}</SelectContent></Select>{moveTargets.length > 0 && <Select onValueChange={moveAccount} disabled={busy}><SelectTrigger className="h-9 w-56" aria-label="Move selected to account"><SelectValue placeholder="Move to account" /></SelectTrigger><SelectContent>{moveTargets.map((t) => <SelectItem key={t.value} value={t.value}>{t.label}</SelectItem>)}</SelectContent></Select>}<Select onValueChange={tagSelected} disabled={busy || !accountFields?.tags.length}><SelectTrigger className="h-9 w-36" aria-label="Tag selected"><SelectValue placeholder="Add tag" /></SelectTrigger><SelectContent>{(accountFields?.tags ?? []).map((tag) => <SelectItem key={tag.id} value={tag.name}>{tag.name}</SelectItem>)}</SelectContent></Select>{(!scope || ["owner", "admin", "manager"].includes(acct.account?.role ?? "")) && <Button variant="destructive" size="sm" disabled={busy} onClick={deleteSelected}>Delete</Button>}<Button variant="ghost" size="sm" onClick={() => setSelected(new Set())}>Clear selection</Button></div>}

      {acct.denied || loadError ? <AccountDenied /> : isLoading || isFetching || navigationPending || !acct.ready ? (
        <div className="surface space-y-3 p-5">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-10 w-full" />)}</div>
      ) : rows.length === 0 ? (
        <EmptyState icon={<Users className="size-5" />} title={data?.total ? "No matches" : "No prospects yet"} body={data?.total ? "Try clearing a filter or searching for something else." : "Analyze your first business to discover potential opportunities."} action={<Button asChild><Link to="/prospects/new">Add Prospect</Link></Button>} />
      ) : <>
        <div className={isFetching ? "surface overflow-x-auto overscroll-x-contain opacity-60" : "surface overflow-x-auto overscroll-x-contain"}>
          <table className="w-full text-sm">
            <thead><tr className="border-b border-border text-left text-xs text-muted-foreground">
              <th className="w-8 min-w-8 pl-3"><input type="checkbox" aria-label="Select visible prospects" checked={rows.length > 0 && rows.every((p) => selected.has(p.id))} onChange={(e) => setSelected(e.target.checked ? new Set([...selected, ...rows.map((p) => p.id)]) : new Set([...selected].filter((id) => !rows.some((p) => p.id === id))))} /></th>
              <th className="w-10 min-w-10 py-3 pl-4"><span className="sr-only">Starred</span></th><th className="min-w-[150px] px-3 py-3 font-medium">Business</th><th className="min-w-[110px] px-3 py-3 font-medium">Assignee</th><th className="min-w-[100px] px-3 py-3 font-medium">Industry</th><th className="min-w-[140px] px-3 py-3 font-medium">Tags</th>{(accountFields?.definitions ?? []).filter((field) => visibleFields.includes(field.id)).map((field) => <th key={field.id} className="min-w-[120px] px-3 py-3 font-medium">{field.name}</th>)}<th className="min-w-[110px] px-3 py-3 font-medium">Location</th><th className="min-w-[60px] px-3 py-3 font-medium">Score</th><th className="min-w-[96px] px-3 py-3 font-medium"><button onClick={() => update({ sort: "fit" })}>Fit · estimate</button></th><th className="min-w-[110px] px-3 py-3 font-medium"><button onClick={() => update({ sort: "timing" })}>Timing · estimate</button></th><th className="min-w-[140px] px-3 py-3 font-medium">Opportunity</th><th className="min-w-[96px] px-3 py-3 font-medium">Status</th><th className="min-w-[140px] px-3 py-3 font-medium">Next action</th><th className="min-w-[92px] px-3 py-3 font-medium">Added</th>
            </tr></thead>
            <tbody>{rows.map((p) => {
              const location = [p.city, p.country].filter(Boolean).join(", ") || "—";
              const opportunity = p.top_opportunity ?? "Not analyzed yet";
              const next = nextAction(p);
              return <tr key={p.id} className="border-b border-border last:border-0 hover:bg-secondary/60">
                <td className="pl-3"><input type="checkbox" aria-label={`Select ${p.business_name}`} checked={selected.has(p.id)} onChange={(e) => setSelected((current) => { const picked = new Set(current); if (e.target.checked) picked.add(p.id); else picked.delete(p.id); return picked; })} /></td>
                <td className="py-3 pl-4"><button aria-label={p.starred ? "Unstar" : "Star"} onClick={() => star(p.id, !p.starred)} className="text-muted-foreground transition-colors hover:text-warning"><Star className={p.starred ? "size-4 fill-warning text-warning" : "size-4"} /></button></td>
                <td className="px-3 py-3 font-medium"><Link to="/prospects/$id" params={{ id: p.id }} title={p.business_name} className="block max-w-[260px] truncate hover:underline">{p.business_name}</Link></td>
                <td className="px-3 py-3 text-muted-foreground">{staffName(p.assignee_id)}</td>
                <td className="px-3 py-3 text-muted-foreground"><span title={p.industry ?? undefined} className="block max-w-[180px] truncate">{p.industry ?? "—"}</span></td>
                <td className="px-3 py-3"><div className="flex max-w-[240px] flex-wrap gap-1">{p.tags.map((tag) => <span key={tag} className="rounded-full bg-secondary px-2 py-0.5 text-xs">{tag}</span>)}</div></td>
                {(accountFields?.definitions ?? []).filter((field) => visibleFields.includes(field.id)).map((field) => <td key={field.id} className="px-3 py-3 text-muted-foreground">{String((p.custom_fields as Record<string, unknown> | null)?.[field.id] ?? "—")}</td>)}
                <td className="px-3 py-3 text-muted-foreground"><span title={location} className="block max-w-[200px] truncate">{location}</span></td>
                <td className="px-3 py-3"><ScoreBadge score={p.opportunity_score} /></td><td className="px-3 py-3">{p.fit_score ?? "—"}</td><td className="px-3 py-3">{p.timing_score ?? "—"}</td>
                <td className="px-3 py-3 text-muted-foreground"><span title={opportunity} className="block max-w-[240px] truncate">{opportunity}</span></td>
                <td className="px-3 py-3 whitespace-nowrap"><StatusBadge status={p.status as ProspectStatus} /></td>
                <td className="px-3 py-3"><Link to="/prospects/$id" params={{ id: p.id }} title={next} className="flex max-w-[220px] items-center gap-1 text-primary hover:underline"><span className="truncate">{next}</span><ArrowUpRight className="size-3 shrink-0" /></Link></td>
                <td className="px-3 py-3 whitespace-nowrap text-muted-foreground">{formatDistanceToNow(new Date(p.created_at), { addSuffix: true })}</td>
              </tr>;
            })}</tbody>
          </table>
        </div>
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 text-sm text-muted-foreground">
          <span>{isFetching || navigationPending ? "Updating matching prospects…" : `${data?.total ?? 0} matching prospects · ${rows.length} on this page`}</span>
          <div className="flex gap-2"><Button variant="outline" size="sm" onClick={goPrevious} disabled={!cursorHistory.length}><ArrowLeft className="size-4" /> Previous</Button><Button variant="outline" size="sm" onClick={goNext} disabled={!data?.nextCursor}>Next <ArrowRight className="size-4" /></Button></div>
        </div>
      </>}
    </AppShell>
  );
}

function Filter({ label, value, onChange, options }: { label: string; value: string; onChange: (value: string) => void; options: { value: string; label: string }[] }) {
  return <Select value={value || "all"} onValueChange={(next) => onChange(next === "all" ? "" : next)}><SelectTrigger className="h-11 w-full" aria-label={label}><SelectValue placeholder={label} /></SelectTrigger><SelectContent><SelectItem value="all">All {label.toLowerCase()}</SelectItem>{options.map((option) => <SelectItem key={option.value} value={option.value}>{option.label}</SelectItem>)}</SelectContent></Select>;
}
