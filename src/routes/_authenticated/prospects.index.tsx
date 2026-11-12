import { createFileRoute, Link } from "@tanstack/react-router";
import { z } from "zod";
import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useQueryClient } from "@tanstack/react-query";
import { Download, FileSpreadsheet, Lock, Plus, Search, Star, Users, ArrowUpRight, Sparkles } from "lucide-react";
import { toast } from "sonner";
import { usePlan } from "@/components/plan-gate";
import { toggleStar } from "@/lib/agency.functions";
import { exportCsv, exportXlsx } from "@/lib/export-sheets";
import { exportPipelineCsv } from "@/lib/crm.functions";
import { CsvImport } from "@/components/csv-import";
import { ClientShareButton } from "@/components/client-share-button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { formatDistanceToNow } from "date-fns";
import { AppShell } from "@/components/app-shell";
import { EmptyState, ScoreBadge, StatusBadge } from "@/components/data-bits";
import { listProspects, updateProspect } from "@/lib/prospects.functions";
import { analyzeProspect } from "@/lib/analysis.functions";
import { useMyContext } from "@/components/app-shell";
import { AccountDenied, useAccountScope } from "@/lib/account-scope";
import { moveToClient, moveToPersonal } from "@/lib/agency-scope.functions";
import { nextAction } from "@/lib/next-action";
import { INDUSTRIES, STATUSES } from "@/lib/prospectiq";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

export const Route = createFileRoute("/_authenticated/prospects/")({
  validateSearch: z.object({ account: z.string().uuid().optional().catch(undefined), account_org: z.string().uuid().optional().catch(undefined) }),
  head: () => ({
    meta: [
      { title: "Prospects — Rover" },
      { name: "description", content: "Every business you've added, scored and ready to pitch." },
      { name: "robots", content: "noindex" },
      { property: "og:title", content: "Prospects — Rover" },
      { property: "og:description", content: "Every business you've added, scored and ready to pitch." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: ProspectsPage,
});

type SortKey = "created" | "score" | "name";

function ProspectsPage() {
  const acct = useAccountScope();
  const scope = acct.scope;
  const { data, isLoading, error: loadError } = useQuery({ queryKey: ["prospects", acct.key], queryFn: () => listProspects({ data: { scope } }), enabled: acct.ready, retry: false });
  const [q, setQ] = useState("");
  const [industry, setIndustry] = useState("all");
  const [status, setStatus] = useState("all");
  const [priority, setPriority] = useState("all");
  const [sort, setSort] = useState<SortKey>("created");
  const [starredOnly, setStarredOnly] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const { data: me } = useMyContext();
  const { can } = usePlan();
  const queryClient = useQueryClient();
  const upsell = (what: string, tier: string) =>
    toast(`${what} is available on ${tier} and above`, {
      action: { label: "See plans", onClick: () => (window.location.href = "/pricing") },
    });

  async function star(id: string, starred: boolean) {
    if (!can("star_prospects")) {
      upsell("Starring prospects", "Starter");
      return;
    }
    await toggleStar({ data: { id, starred } });
    await queryClient.invalidateQueries({ queryKey: ["prospects"] });
  }

  async function analyzeSelected() {
    const ids = [...selected];
    const remaining = Math.max((me?.usage?.analysis_limit ?? 10) - (me?.usage?.analyses_used ?? 0), 0);
    if (remaining < ids.length) { toast.error(`Need ${ids.length} analysis credits; ${remaining} remaining.`); return; }
    setBusy(true);
    let success = 0;
    for (const id of ids) {
      try { await analyzeProspect({ data: { prospect_id: id, scope } }); success++; }
      catch (error) {
        if (error instanceof Error && error.message.includes("NO_CREDITS")) break;
      }
    }
    await Promise.all([queryClient.invalidateQueries({ queryKey: ["prospects"] }), queryClient.invalidateQueries({ queryKey: ["me"] })]);
    toast(success === ids.length ? "Analysis complete" : `Analyzed ${success} of ${ids.length}. Failed analyses were not charged.`);
    setBusy(false); setSelected(new Set());
  }

  async function moveSelected(status: string) {
    setBusy(true);
    let success = 0;
    for (const id of selected) {
      try { await updateProspect({ data: { id, patch: { status }, scope } }); success++; } catch { /* report partial success */ }
    }
    await queryClient.invalidateQueries({ queryKey: ["prospects"] });
    toast(success === selected.size ? `${success} prospects moved to ${status}` : `Moved ${success} of ${selected.size} prospects`);
    setBusy(false); setSelected(new Set());
  }

  // Agency A1 move tool: personal → a client account (manager+), or back to its creator (owner/admin).
  async function moveAccount(target: string) {
    if (selected.size > 500) { toast.error("Move up to 500 prospects at a time."); return; }
    setBusy(true);
    try {
      const ids = [...selected];
      if (target === "personal") {
        const r = await moveToPersonal({ data: { prospectIds: ids } });
        toast(`${r.moved} moved back to personal`);
      } else {
        const a = acct.accounts.find((x) => x.spaceId === target);
        if (!a) return;
        const r = await moveToClient({ data: { prospectIds: ids, orgId: a.orgId, spaceId: a.spaceId } });
        toast(`${r.moved} moved to ${a.name}${r.already ? ` · ${r.already} already there` : ""}${r.skipped ? ` · ${r.skipped} skipped` : ""}`);
      }
      await queryClient.invalidateQueries({ queryKey: ["prospects"] });
      setSelected(new Set());
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not move these prospects.");
    } finally {
      setBusy(false);
    }
  }
  const moveTargets = scope
    ? (["owner", "admin"].includes(acct.account?.role ?? "") ? [{ value: "personal", label: "Back to creator (personal)" }] : [])
    : acct.accounts.filter((a) => ["owner", "admin", "manager"].includes(a.role)).map((a) => ({ value: a.spaceId, label: `${a.orgName} · ${a.name}` }));

  const rows = useMemo(() => {
    let list = data ?? [];
    const needle = q.trim().toLowerCase();
    if (needle) {
      list = list.filter(
        (p) =>
          p.business_name.toLowerCase().includes(needle) ||
          (p.city ?? "").toLowerCase().includes(needle) ||
          (p.website ?? "").toLowerCase().includes(needle),
      );
    }
    if (industry !== "all") list = list.filter((p) => p.industry === industry);
    if (status !== "all") list = list.filter((p) => p.status === status);
    if (priority !== "all") list = list.filter((p) => p.priority === priority);
    if (starredOnly) list = list.filter((p) => p.starred);

    return [...list].sort((a, b) => {
      if (sort === "score") return (b.opportunity_score ?? -1) - (a.opportunity_score ?? -1);
      if (sort === "name") return a.business_name.localeCompare(b.business_name);
      return new Date(b.created_at).getTime() - new Date(a.created_at).getTime();
    });
  }, [data, q, industry, status, priority, sort, starredOnly]);

  return (
    <AppShell
      title="Prospects"
      subtitle={`${data?.length ?? 0} businesses in your database`}
      actions={
        <>
        {scope && <ClientShareButton orgId={scope.orgId} spaceId={scope.spaceId} ids={[...selected]} kind="leads" />}
        {!acct.scope && <CsvImport enabled={can("sheet_export")} onLocked={() => upsell("CSV import", "Pro")} />}
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="outline" size="sm" disabled={!rows.length}>
              {can("sheet_export") ? <Download className="size-4" /> : <Lock className="size-4" />} Export
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem
              onSelect={() => (can("sheet_export") ? exportXlsx(rows) : upsell("Excel export", "Pro"))}
            >
              <FileSpreadsheet className="size-4" /> Excel (.xlsx)
            </DropdownMenuItem>
            <DropdownMenuItem
              onSelect={() => (can("sheet_export") ? exportCsv(rows) : upsell("Google Sheets export", "Pro"))}
            >
              <FileSpreadsheet className="size-4" /> Google Sheets (.csv)
            </DropdownMenuItem>
            {!acct.scope && <DropdownMenuItem
              onSelect={async () => {
                if (!can("sheet_export")) { upsell("Full pipeline export", "Pro"); return; }
                try {
                  const { csv } = await exportPipelineCsv();
                  const url = URL.createObjectURL(new Blob(["\uFEFF" + csv], { type: "text/csv" }));
                  Object.assign(document.createElement("a"), { href: url, download: "rover-pipeline.csv" }).click();
                  URL.revokeObjectURL(url);
                } catch { toast.error("Export failed"); }
              }}
            >
              <FileSpreadsheet className="size-4" /> Full pipeline with contacts & deals (.csv)
            </DropdownMenuItem>}
          </DropdownMenuContent>
        </DropdownMenu>
        <Button asChild size="sm">
          <Link to="/prospects/new">
            <Plus className="size-4" /> Add Prospect
          </Link>
        </Button>
        </>
      }
    >
      <div className="surface mb-5 flex flex-col gap-3 p-4 lg:flex-row lg:items-center">
        <div className="relative flex-1">
          <Search
            className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
            aria-hidden
          />
          <Input
            aria-label="Search prospects"
            placeholder="Search by name, city or website"
            className="h-11 pl-9"
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
        </div>
        <Button
          variant={starredOnly ? "default" : "outline"}
          className="h-11"
          onClick={() => (can("star_prospects") ? setStarredOnly((v) => !v) : upsell("Starred prospects", "Starter"))}
        >
          <Star className={starredOnly ? "size-4 fill-current" : "size-4"} /> Starred
        </Button>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          <Filter label="Industry" value={industry} onChange={setIndustry} options={[...INDUSTRIES]} />
          <Filter label="Status" value={status} onChange={setStatus} options={[...STATUSES]} />
          <Filter label="Priority" value={priority} onChange={setPriority} options={["High", "Medium", "Low"]} />
          <Select value={sort} onValueChange={(v) => setSort(v as SortKey)}>
            <SelectTrigger className="h-11 w-full" aria-label="Sort">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="created">Newest</SelectItem>
              <SelectItem value="score">Highest score</SelectItem>
              <SelectItem value="name">Name A–Z</SelectItem>
            </SelectContent>
          </Select>
        </div>
      </div>

      {selected.size > 0 && <div className="surface mb-4 flex flex-wrap items-center gap-2 p-3 text-sm"><span className="mr-2 font-medium">{selected.size} selected</span><Button size="sm" disabled={busy} onClick={analyzeSelected}><Sparkles className="size-4" /> Analyze · up to {selected.size} credits</Button><Select onValueChange={moveSelected} disabled={busy}><SelectTrigger className="h-9 w-44" aria-label="Move selected to stage"><SelectValue placeholder="Move to stage" /></SelectTrigger><SelectContent>{STATUSES.map((s) => <SelectItem key={s} value={s}>{s}</SelectItem>)}</SelectContent></Select>{moveTargets.length > 0 && <Select onValueChange={moveAccount} disabled={busy}><SelectTrigger className="h-9 w-56" aria-label="Move selected to account"><SelectValue placeholder="Move to account" /></SelectTrigger><SelectContent>{moveTargets.map((t) => <SelectItem key={t.value} value={t.value}>{t.label}</SelectItem>)}</SelectContent></Select>}<Button variant="ghost" size="sm" onClick={() => setSelected(new Set())}>Clear selection</Button></div>}

      {acct.denied || loadError ? (
        <AccountDenied />
      ) : isLoading || !acct.ready ? (
        <div className="surface space-y-3 p-5">
          {[0, 1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-10 w-full" />
          ))}
        </div>
      ) : rows.length === 0 ? (
        <EmptyState
          icon={<Users className="size-5" />}
          title={data?.length ? "No matches" : "No prospects yet"}
          body={
            data?.length
              ? "Try clearing a filter or searching for something else."
              : "Analyze your first business to discover potential opportunities."
          }
          action={
            <Button asChild>
              <Link to="/prospects/new">Add Prospect</Link>
            </Button>
          }
        />
      ) : (
        <div className="surface overflow-x-auto overscroll-x-contain">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-border text-left text-xs text-muted-foreground">
                <th className="w-8 min-w-8 pl-3"><input type="checkbox" aria-label="Select visible prospects" checked={rows.length > 0 && rows.every((p) => selected.has(p.id))} onChange={(e) => setSelected(e.target.checked ? new Set([...selected, ...rows.map((p) => p.id)]) : new Set([...selected].filter((id) => !rows.some((p) => p.id === id))))} /></th>
                <th className="w-10 min-w-10 py-3 pl-4"><span className="sr-only">Starred</span></th>
                <th className="min-w-[150px] px-3 py-3 font-medium">Business</th>
                <th className="min-w-[100px] px-3 py-3 font-medium">Industry</th>
                <th className="min-w-[110px] px-3 py-3 font-medium">Location</th>
                <th className="min-w-[60px] px-3 py-3 font-medium">Score</th>
                <th className="min-w-[140px] px-3 py-3 font-medium">Opportunity</th>
                <th className="min-w-[96px] px-3 py-3 font-medium">Status</th>
                <th className="min-w-[140px] px-3 py-3 font-medium">Next action</th>
                <th className="min-w-[92px] px-3 py-3 font-medium">Added</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((p) => {
                const location = [p.city, p.country].filter(Boolean).join(", ") || "—";
                const opportunity = p.top_opportunity ?? "Not analyzed yet";
                const next = nextAction(p);
                return (
                <tr key={p.id} className="border-b border-border last:border-0 hover:bg-secondary/60">
                  <td className="pl-3"><input type="checkbox" aria-label={`Select ${p.business_name}`} checked={selected.has(p.id)} onChange={(e) => setSelected((current) => { const picked = new Set(current); if (e.target.checked) picked.add(p.id); else picked.delete(p.id); return picked; })} /></td>
                  <td className="py-3 pl-4">
                    <button
                      aria-label={p.starred ? "Unstar" : "Star"}
                      onClick={() => star(p.id, !p.starred)}
                      className="text-muted-foreground transition-colors hover:text-warning"
                    >
                      <Star className={p.starred ? "size-4 fill-warning text-warning" : "size-4"} />
                    </button>
                  </td>
                  <td className="px-3 py-3 font-medium">
                    <Link to="/prospects/$id" params={{ id: p.id }} title={p.business_name} className="block max-w-[260px] truncate hover:underline">
                      {p.business_name}
                    </Link>
                  </td>
                  <td className="px-3 py-3 text-muted-foreground"><span title={p.industry ?? undefined} className="block max-w-[180px] truncate">{p.industry ?? "—"}</span></td>
                  <td className="px-3 py-3 text-muted-foreground"><span title={location} className="block max-w-[200px] truncate">{location}</span></td>
                  <td className="px-3 py-3">
                    <ScoreBadge score={p.opportunity_score} />
                  </td>
                  <td className="px-3 py-3 text-muted-foreground"><span title={opportunity} className="block max-w-[240px] truncate">{opportunity}</span></td>
                  <td className="px-3 py-3 whitespace-nowrap">
                    <StatusBadge status={p.status} />
                  </td>
                  <td className="px-3 py-3"><Link to="/prospects/$id" params={{ id: p.id }} title={next} className="flex max-w-[220px] items-center gap-1 text-primary hover:underline"><span className="truncate">{next}</span> <ArrowUpRight className="size-3 shrink-0" /></Link></td>
                  <td className="px-3 py-3 whitespace-nowrap text-muted-foreground">
                    {formatDistanceToNow(new Date(p.created_at), { addSuffix: true })}
                  </td>
                </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </AppShell>
  );
}

function Filter({
  label,
  value,
  onChange,
  options,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  options: string[];
}) {
  return (
    <Select value={value} onValueChange={onChange}>
      <SelectTrigger className="h-11 w-full" aria-label={label}>
        <SelectValue placeholder={label} />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value="all">All {label.toLowerCase()}</SelectItem>
        {options.map((o) => (
          <SelectItem key={o} value={o}>
            {o}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
