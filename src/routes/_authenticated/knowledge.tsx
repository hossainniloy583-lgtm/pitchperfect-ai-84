import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { AppShell } from "@/components/app-shell";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { OrgKnowledge, OrgKnowledgeOptIn, useKnowledgeOrgs } from "@/components/org-knowledge-panels";
import { AskTab, FactDialog, FactsTab, LibraryTab, OverviewTab, SuggestionsTab, useKnowledge, type FactDraft } from "@/components/knowledge-panels";
import { cn } from "@/lib/utils";
import { CopyFromPersonal } from "@/components/copy-from-personal";

const TABS = ["overview", "facts", "library", "suggestions", "ask"] as const;
type Tab = (typeof TABS)[number];
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const Route = createFileRoute("/_authenticated/knowledge")({
  validateSearch: (s: Record<string, unknown>): { tab?: Tab; scope?: string } => ({
    ...(TABS.includes(s["tab"] as Tab) && s["tab"] !== "overview" ? { tab: s["tab"] as Tab } : {}),
    ...(typeof s["scope"] === "string" && UUID.test(s["scope"]) ? { scope: s["scope"] } : {}),
  }),
  head: () => ({
    meta: [
      { title: "Knowledge — Rover" },
      { name: "description", content: "Teach Rover your business: readiness, confirmed facts, a private library, suggestions with quotes and cited answers." },
      { name: "robots", content: "noindex" },
      { property: "og:title", content: "Knowledge — Rover" },
      { property: "og:description", content: "What Rover knows about your business, with sources." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: KnowledgePage,
});

function KnowledgePage() {
  const { tab = "overview", scope } = Route.useSearch();
  const navigate = useNavigate({ from: "/knowledge" });
  const { data, isLoading, error } = useKnowledge();
  const orgs = useKnowledgeOrgs();
  const [draft, setDraft] = useState<FactDraft | null>(null);
  const setTab = (t: Tab) => navigate({ search: t === "overview" ? {} : { tab: t } });
  const teamOrg = scope ? orgs.data?.orgs.find((o) => o.id === scope) : undefined;
  const pending = data?.facts.filter((f) => f.status === "proposed").length ?? 0;
  const label: Record<Tab, string> = { overview: "Overview", facts: "Facts", library: "Library", suggestions: pending ? `Suggestions (${pending})` : "Suggestions", ask: "Ask" };

  return (
    <AppShell title="Knowledge" subtitle="Teach Rover your business — agents only use what you confirm"
      actions={<Button variant="outline" size="sm" asChild><Link to="/verifier" search={{ tab: "proof" }}>Proof library</Link></Button>}>
      <CopyFromPersonal what="knowledge" invalidate={[["knowledge"], ["org-knowledge"]]} />
      {(orgs.data?.orgs.length ?? 0) > 0 && (
        <div className="mb-4 flex flex-col gap-2 sm:flex-row sm:items-center">
          <Select value={scope ?? "me"} onValueChange={(v) => navigate({ search: v === "me" ? {} : { scope: v } })}>
            <SelectTrigger aria-label="Knowledge scope" className="w-full sm:w-72"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="me">My knowledge</SelectItem>
              {orgs.data?.orgs.map((o) => <SelectItem key={o.id} value={o.id}>Team: {o.name}</SelectItem>)}
            </SelectContent>
          </Select>
        </div>
      )}
      {scope ? (
        orgs.isLoading ? <p className="text-sm text-muted-foreground">Loading…</p>
          : teamOrg ? <OrgKnowledge key={teamOrg.id} orgId={teamOrg.id} initialView={tab === "library" || tab === "suggestions" || tab === "ask" ? tab : "facts"} />
          : <p className="text-sm text-muted-foreground">This team knowledge isn't available to you.</p>
      ) : (<>
        <div role="tablist" aria-label="Knowledge sections" className="mb-5 flex gap-1 overflow-x-auto border-b border-border">
          {TABS.map((t) => (
            <button key={t} role="tab" type="button" aria-selected={tab === t} onClick={() => setTab(t)}
              className={cn("-mb-px shrink-0 border-b-2 px-3 py-2 text-sm", tab === t ? "border-primary font-medium text-primary" : "border-transparent text-muted-foreground hover:text-foreground")}>
              {label[t]}
            </button>
          ))}
        </div>
        {isLoading ? <p className="text-sm text-muted-foreground">Loading…</p>
          : error || !data ? <p className="text-sm text-destructive">Knowledge couldn't be loaded. Refresh to try again.</p>
          : (
            <div role="tabpanel" aria-label={label[tab]}>
              {tab === "overview" && <OverviewTab data={data} onAddFact={setDraft} onTab={setTab} />}
              {tab === "facts" && <FactsTab data={data} onAddFact={setDraft} />}
              {tab === "library" && <LibraryTab data={data} />}
              {tab === "suggestions" && <SuggestionsTab data={data} />}
              {tab === "ask" && <AskTab data={data} onAddFact={setDraft} />}
            </div>
          )}
        {tab === "overview" && <div className="mt-5"><OrgKnowledgeOptIn /></div>}
      </>)}
      <FactDialog draft={draft} onClose={() => setDraft(null)} data={data} />
    </AppShell>
  );
}
