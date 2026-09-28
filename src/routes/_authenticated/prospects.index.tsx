import { createFileRoute, Link } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useQueryClient } from "@tanstack/react-query";
import { Download, FileSpreadsheet, Lock, Plus, Search, Star, Users, ArrowUpRight } from "lucide-react";
import { toast } from "sonner";
import { usePlan } from "@/components/plan-gate";
import { toggleStar } from "@/lib/agency.functions";
import { exportCsv, exportXlsx } from "@/lib/export-sheets";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { formatDistanceToNow } from "date-fns";
import { AppShell } from "@/components/app-shell";
import { EmptyState, ScoreBadge, StatusBadge } from "@/components/data-bits";
import { listProspects } from "@/lib/prospects.functions";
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
  head: () => ({
    meta: [
      { title: "Prospects — Rover" },
      { name: "description", content: "Every business you've added, scored and ready to pitch." },
      { name: "robots", content: "noindex" },
      { property: "og:title", content: "Prospects — Rover" },
      { property: "og:description", content: "Every business you've added, scored and ready to pitch." },
    ],
  }),
  component: ProspectsPage,
});

type SortKey = "created" | "score" | "name";

function ProspectsPage() {
  const { data, isLoading } = useQuery({ queryKey: ["prospects"], queryFn: () => listProspects() });
  const [q, setQ] = useState("");
  const [industry, setIndustry] = useState("all");
  const [status, setStatus] = useState("all");
  const [priority, setPriority] = useState("all");
  const [sort, setSort] = useState<SortKey>("created");
  const [starredOnly, setStarredOnly] = useState(false);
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

      {isLoading ? (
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
        <div className="surface overflow-x-auto">
          <table className="w-full min-w-[820px] text-sm">
            <thead>
              <tr className="border-b border-border text-left text-xs text-muted-foreground">
                <th className="w-10 py-3 pl-4"><span className="sr-only">Starred</span></th>
                <th className="px-5 py-3 font-medium">Business</th>
                <th className="px-5 py-3 font-medium">Industry</th>
                <th className="px-5 py-3 font-medium">Location</th>
                <th className="px-5 py-3 font-medium">Score</th>
                 <th className="px-5 py-3 font-medium">Opportunity</th>
                <th className="px-5 py-3 font-medium">Status</th>
                 <th className="px-5 py-3 font-medium">Next action</th>
                <th className="px-5 py-3 font-medium">Added</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((p) => (
                <tr key={p.id} className="border-b border-border last:border-0 hover:bg-secondary/60">
                  <td className="py-3 pl-4">
                    <button
                      aria-label={p.starred ? "Unstar" : "Star"}
                      onClick={() => star(p.id, !p.starred)}
                      className="text-muted-foreground transition-colors hover:text-warning"
                    >
                      <Star className={p.starred ? "size-4 fill-warning text-warning" : "size-4"} />
                    </button>
                  </td>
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
                  <td className="max-w-[220px] truncate px-5 py-3 text-muted-foreground">
                    {p.top_opportunity ?? "Not analyzed yet"}
                  </td>
                  <td className="px-5 py-3">
                    <StatusBadge status={p.status} />
                  </td>
                   <td className="px-5 py-3 whitespace-nowrap"><Link to="/prospects/$id" params={{ id: p.id }} className="inline-flex items-center gap-1 text-primary hover:underline">{nextAction(p)} <ArrowUpRight className="size-3" /></Link></td>
                  <td className="px-5 py-3 whitespace-nowrap text-muted-foreground">
                    {formatDistanceToNow(new Date(p.created_at), { addSuffix: true })}
                  </td>
                </tr>
              ))}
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
