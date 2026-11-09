import { useMemo, useState } from "react";
import { Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { format } from "date-fns";
import { AlertTriangle, CheckCircle2, CircleDashed, Download, ExternalLink, FileText, Globe, Loader2, Search, Trash2, Type, Upload } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { Progress } from "@/components/ui/progress";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { confirmFact, correctFact, forgetFact, saveFact } from "@/lib/brain.functions";
import {
  addKnowledgeText, addKnowledgeWebsite, askKnowledge, confirmSuggestions, deleteKnowledgeSource, dismissSuggestion, editSuggestion,
  getKnowledge, getSourceFileUrl, importKnowledgeDoc, listImportableDocs, processKnowledgeUpload, reconfirmFact, resolveFactConflict, startKnowledgeUpload,
} from "@/lib/knowledge.functions";
import {
  ACCEPT_ATTR, KNOWLEDGE_LIMITS, KNOWLEDGE_SECTIONS, SECTION_FIELDS, SECTION_LABEL, checkUploadMeta, classifySuggestion, computeReadiness, findConflicts,
  matchable, staleFacts, type Essential, type KnowledgeSection,
} from "@/lib/knowledge";
import { cn } from "@/lib/utils";
import { PublishButton } from "@/components/org-knowledge-panels";

export type KnowledgeData = Awaited<ReturnType<typeof getKnowledge>>;
type Fact = KnowledgeData["facts"][number];
export type FactDraft = { section: KnowledgeSection; label: string; value: string; workspace_id: string | null };

export const KNOWLEDGE_KEY = ["knowledge"] as const;
export function useKnowledge() {
  return useQuery({ queryKey: KNOWLEDGE_KEY, queryFn: () => getKnowledge() });
}
function useRefresh() {
  const qc = useQueryClient();
  return () => qc.invalidateQueries({ queryKey: KNOWLEDGE_KEY });
}
const errMsg = (e: unknown) => (e instanceof Error ? e.message : "Something went wrong.");
const mb = (n: number) => `${(n / 1024 / 1024).toFixed(n < 1024 * 1024 ? 2 : 1)} MB`;

function ScopeSelect({ value, onChange, data, label = "Applies to", includeAll = false }: { value: string; onChange: (v: string) => void; data: KnowledgeData | undefined; label?: string; includeAll?: boolean }) {
  return (
    <Select value={value} onValueChange={onChange}>
      <SelectTrigger aria-label={label} className="w-full sm:w-56"><SelectValue /></SelectTrigger>
      <SelectContent>
        {includeAll && <SelectItem value="all">All scopes</SelectItem>}
        <SelectItem value="company">Company-wide</SelectItem>
        {data?.workspaces.map((w) => <SelectItem key={w.id} value={w.id}>Client: {w.name}</SelectItem>)}
      </SelectContent>
    </Select>
  );
}
const scopeId = (v: string) => (v === "company" || v === "all" ? null : v);

// ------------------------------------------------------------------ fact form

export function FactDialog({ draft, onClose, data }: { draft: FactDraft | null; onClose: () => void; data: KnowledgeData | undefined }) {
  const refresh = useRefresh();
  const [form, setForm] = useState<FactDraft | null>(draft);
  const [prev, setPrev] = useState(draft);
  if (draft !== prev) { setPrev(draft); setForm(draft); }
  const add = useMutation({
    mutationFn: (f: FactDraft) => saveFact({ data: { section: f.section, label: f.label, value: f.value, workspace_id: f.workspace_id } }),
    onSuccess: () => { toast.success("Fact saved"); refresh(); onClose(); },
    onError: (e) => toast.error(errMsg(e)),
  });
  const fields = form ? SECTION_FIELDS[form.section] : undefined;
  return (
    <Dialog open={Boolean(draft)} onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Add a fact</DialogTitle>
          <DialogDescription>Facts you add are confirmed straight away and used by Rover's agents.</DialogDescription>
        </DialogHeader>
        {form && (
          <div className="space-y-3">
            <Select value={form.section} onValueChange={(v) => setForm({ ...form, section: v as KnowledgeSection })}>
              <SelectTrigger aria-label="Section"><SelectValue /></SelectTrigger>
              <SelectContent>{KNOWLEDGE_SECTIONS.map((k) => <SelectItem key={k} value={k}>{SECTION_LABEL[k]}</SelectItem>)}</SelectContent>
            </Select>
            <ScopeSelect value={form.workspace_id ?? "company"} onChange={(v) => setForm({ ...form, workspace_id: scopeId(v) })} data={data} />
            <Input aria-label={fields?.label ?? "Label"} placeholder={fields?.label ?? "Label, e.g. SEO retainer price"} value={form.label} maxLength={120} onChange={(e) => setForm({ ...form, label: e.target.value })} />
            <Textarea aria-label={fields?.value ?? "Fact"} placeholder={fields?.value ?? "Fact, e.g. £1,200–£2,500 per month"} value={form.value} maxLength={2000} onChange={(e) => setForm({ ...form, value: e.target.value })} />
            <Button className="w-full" disabled={!form.label.trim() || !form.value.trim() || add.isPending} onClick={() => add.mutate(form)}>Save fact</Button>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

// ------------------------------------------------------------------ overview + health

const STATUS_STYLE: Record<Essential["status"], { label: string; cls: string; icon: typeof CheckCircle2 }> = {
  good: { label: "Good", cls: "text-success", icon: CheckCircle2 },
  partial: { label: "Partial", cls: "text-warning", icon: CircleDashed },
  missing: { label: "Missing", cls: "text-destructive", icon: AlertTriangle },
};

export function readinessFor(data: KnowledgeData) {
  return computeReadiness({
    profile: data.profile, services: data.services, proofCount: data.proofCount, facts: data.facts,
    offers: data.offers,
    readySources: data.sources.filter((s) => s.status === "ready").length,
  });
}

function FixButton({ e, onAddFact, onTab }: { e: Essential; onAddFact: (d: FactDraft) => void; onTab: (t: "library") => void }) {
  const f = e.fix;
  if (f.kind === "fact") return <Button size="sm" variant="outline" onClick={() => onAddFact({ section: f.section, label: "", value: "", workspace_id: null })}>{e.fixLabel}</Button>;
  if (f.kind === "settings") return <Button size="sm" variant="outline" asChild><Link to="/settings" search={{ tab: f.tab }}>{e.fixLabel}</Link></Button>;
  if (f.kind === "proof") return <Button size="sm" variant="outline" asChild><Link to="/verifier" search={{ tab: "proof" }}>{e.fixLabel}</Link></Button>;
  return <Button size="sm" variant="outline" onClick={() => onTab("library")}>Upload a source</Button>;
}

export function OverviewTab({ data, onAddFact, onTab }: { data: KnowledgeData; onAddFact: (d: FactDraft) => void; onTab: (t: "library" | "suggestions") => void }) {
  const refresh = useRefresh();
  const readiness = useMemo(() => readinessFor(data), [data]);
  const confirmed = data.facts.filter((f) => f.status === "confirmed");
  const stale = useMemo(() => staleFacts(confirmed), [confirmed]);
  const conflicts = useMemo(() => findConflicts(confirmed, data.offers.map((o) => ({ id: o.id, title: o.title, status: o.status, workspace_id: o.workspace_id, price_range: o.fields.price_range ?? null }))), [confirmed, data.offers]);
  const pending = data.facts.filter((f) => f.status === "proposed").length;
  const gaps = readiness.essentials.filter((e) => e.status === "missing");
  const run = async (p: Promise<unknown>, ok: string) => { try { await p; toast.success(ok); refresh(); } catch (e) { toast.error(errMsg(e)); } };
  const wsName = (id: string | null) => (id ? data.workspaces.find((w) => w.id === id)?.name ?? "Client" : "Company-wide");

  return (
    <div className="space-y-6">
      <section className="surface flex flex-col gap-4 p-5 sm:flex-row sm:items-center">
        <div className="flex items-baseline gap-2">
          <span className="text-4xl font-semibold tabular-nums" data-testid="readiness-score">{readiness.score}</span>
          <span className="text-sm text-muted-foreground">/ 100</span>
        </div>
        <div className="min-w-0 flex-1">
          <h2 className="font-semibold">What Rover knows</h2>
          <p className="text-sm text-muted-foreground">Readiness across 8 essentials, from Settings, Offers, the Proof library, your library and confirmed facts.</p>
          <Progress value={readiness.score} className="mt-2 h-2" aria-label={`Readiness ${readiness.score} out of 100`} />
        </div>
        {pending > 0 && <Button variant="outline" onClick={() => onTab("suggestions")}>{pending} suggestion{pending === 1 ? "" : "s"} to review</Button>}
      </section>

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {readiness.essentials.map((e) => {
          const st = STATUS_STYLE[e.status];
          return (
            <article key={e.key} className="surface flex flex-col p-4" aria-label={`${e.label}: ${st.label}`}>
              <div className="flex items-start justify-between gap-2">
                <h3 className="min-w-0 font-medium">{e.label}</h3>
                <span className={cn("inline-flex shrink-0 items-center gap-1 whitespace-nowrap pt-0.5 text-xs font-medium", st.cls)}><st.icon className="h-3.5 w-3.5" aria-hidden />{st.label}</span>
              </div>
              <ul className="mt-2 flex-1 space-y-1 text-sm">
                {e.have.length ? e.have.slice(0, 4).map((h, i) => (
                  <li key={i} className="min-w-0"><span className="block truncate" title={h.text}>{h.text}</span><span className="block text-xs text-muted-foreground">{h.from === "Settings" ? "From Settings" : h.from}</span></li>
                )) : <li className="text-muted-foreground">Nothing yet.</li>}
              </ul>
              {e.status !== "good" && <div className="mt-3"><FixButton e={e} onAddFact={onAddFact} onTab={onTab} /></div>}
            </article>
          );
        })}
      </div>

      <section className="space-y-4">
        <h2 className="font-semibold">Health</h2>
        <div className="surface p-4">
          <h3 className="text-sm font-medium">Gaps ({gaps.length})</h3>
          <p className="mt-1 text-sm text-muted-foreground">{gaps.length ? gaps.map((g) => g.label).join(", ") : "No essentials are missing."}</p>
        </div>
        <div className="surface p-4">
          <h3 className="text-sm font-medium">Conflicts ({conflicts.length})</h3>
          {!conflicts.length && <p className="mt-1 text-sm text-muted-foreground">No conflicting facts.</p>}
          <div className="mt-2 space-y-3">
            {conflicts.map((c) => c.kind === "facts" ? (
              <div key={c.key} className="rounded-lg border border-border p-3" data-testid="conflict">
                <p className="text-sm font-medium">{SECTION_LABEL[c.section as KnowledgeSection] ?? c.section} · “{c.label}” has {c.facts.length} different values</p>
                <ul className="mt-2 space-y-2">
                  {c.facts.map((f) => (
                    <li key={f.id} className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                      <span className="min-w-0 whitespace-pre-wrap break-words text-sm">{f.value} <span className="text-xs text-muted-foreground">· {wsName(f.workspace_id)}</span></span>
                      <Button size="sm" variant="outline" onClick={() => run(resolveFactConflict({ data: { keep: f.id, drop: c.facts.filter((x) => x.id !== f.id).map((x) => x.id) } }), "Conflict resolved")}>Keep this one</Button>
                    </li>
                  ))}
                </ul>
              </div>
            ) : (
              <div key={c.key} className="rounded-lg border border-border p-3" data-testid="conflict">
                <p className="text-sm font-medium">Price for “{c.fact.label}” differs from the offer card “{c.offer.title}”</p>
                <p className="mt-1 text-sm">Fact: {c.fact.value}</p>
                <p className="text-sm">Offer: {c.offer.price_range}</p>
                <div className="mt-2 flex flex-wrap gap-2">
                  <Button size="sm" variant="outline" onClick={() => run(resolveFactConflict({ data: { keep: null, drop: [c.fact.id] } }), "Kept the offer price")}>Keep offer price</Button>
                  <Button size="sm" variant="ghost" asChild><Link to="/settings" search={{ tab: "offers" }}>Keep fact — update the offer</Link></Button>
                </div>
              </div>
            ))}
          </div>
        </div>
        <div className="surface p-4">
          <h3 className="text-sm font-medium">Stale ({stale.length})</h3>
          <p className="mt-1 text-sm text-muted-foreground">Confirmed facts not checked for {KNOWLEDGE_LIMITS.staleDays} days.</p>
          <ul className="mt-2 space-y-2">
            {stale.slice(0, 20).map((f) => (
              <li key={f.id} className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                <span className="min-w-0 text-sm"><span className="font-medium">{f.label}</span> — {f.value} <span className="text-xs text-muted-foreground">· checked {format(new Date(f.checked_at), "d MMM yyyy")}</span></span>
                <Button size="sm" variant="outline" onClick={() => run(reconfirmFact({ data: { id: f.id } }), "Marked as still true")}>Still true</Button>
              </li>
            ))}
          </ul>
        </div>
      </section>
    </div>
  );
}

// ------------------------------------------------------------------ facts

function sourceBadge(f: Fact, removed: Set<string>) {
  if (f.source_id && removed.has(f.source_id)) return "Source removed";
  return ({ manual: "Typed in", website: "From website", upload: "From a file", text: "From pasted text", doc: "From workspace doc", document: "From a document", legacy: "From Settings" } as Record<string, string>)[f.source_kind] ?? f.source_kind;
}

function UsedThisWeek({ n }: { n: number | undefined }) {
  return <span className="text-xs text-muted-foreground" data-testid="used-this-week">{n ? `Used in ${n} output${n === 1 ? "" : "s"} this week` : "Not used this week"}</span>;
}

function FactRow({ fact, scope, badge, onChanged, extra }: { fact: Fact; scope: string; badge: string; onChanged: () => void; extra?: React.ReactNode }) {
  const [editing, setEditing] = useState(false);
  const [showQuote, setShowQuote] = useState(false);
  const [label, setLabel] = useState(fact.label);
  const [value, setValue] = useState(fact.value);
  const run = async (p: Promise<unknown>, ok: string) => { try { await p; toast.success(ok); setEditing(false); onChanged(); } catch (e) { toast.error(errMsg(e)); } };
  const proposed = fact.status === "proposed";
  return (
    <div className="rounded-lg border border-border p-3" data-testid={proposed ? "suggestion" : "fact"}>
      {editing ? (
        <div className="space-y-2">
          <Input aria-label="Label" value={label} maxLength={120} onChange={(e) => setLabel(e.target.value)} />
          <Textarea aria-label="Value" value={value} maxLength={2000} onChange={(e) => setValue(e.target.value)} />
          <div className="flex gap-2">
            <Button size="sm" onClick={() => run(proposed ? editSuggestion({ data: { id: fact.id, label, value } }) : correctFact({ data: { id: fact.id, label, value } }), proposed ? "Saved and confirmed" : "Correction saved")}>{proposed ? "Save & confirm" : "Save correction"}</Button>
            <Button size="sm" variant="ghost" onClick={() => setEditing(false)}>Cancel</Button>
          </div>
        </div>
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-medium break-words">{fact.label}</span>
            <Badge variant="outline">{scope}</Badge>
            <Badge variant="secondary">{badge}</Badge>
            {fact.revision > 1 && <Badge variant="outline">Rev {fact.revision}</Badge>}
            {extra}
          </div>
          <p className="mt-1 whitespace-pre-wrap break-words text-sm">{fact.value}</p>
          {fact.quote && showQuote && <blockquote className="mt-2 border-l-2 border-border pl-3 text-sm italic text-muted-foreground">“{fact.quote}”</blockquote>}
          <p className="mt-1 text-xs text-muted-foreground">{proposed ? "Suggested" : "Checked"} {format(new Date(proposed ? fact.created_at : fact.checked_at), "d MMM yyyy")}</p>
          <div className="mt-2 flex flex-wrap gap-1">
            {proposed && <Button size="sm" onClick={() => run(confirmFact({ data: { id: fact.id } }), "Confirmed")}>Confirm</Button>}
            <Button size="sm" variant="ghost" onClick={() => setEditing(true)}>{proposed ? "Edit" : "Correct"}</Button>
            {proposed ? <Button size="sm" variant="ghost" onClick={() => run(dismissSuggestion({ data: { id: fact.id } }), "Dismissed")}>Dismiss</Button>
              : <Button size="sm" variant="ghost" onClick={() => run(forgetFact({ data: { id: fact.id } }), "Forgotten")}>Forget</Button>}
            {!proposed && <PublishButton kind="fact" id={fact.id} />}
            {fact.quote && <Button size="sm" variant="ghost" aria-expanded={showQuote} onClick={() => setShowQuote((v) => !v)}>{showQuote ? "Hide quote" : "Show quote"}</Button>}
          </div>
        </>
      )}
    </div>
  );
}

export function FactsTab({ data, onAddFact }: { data: KnowledgeData; onAddFact: (d: FactDraft) => void }) {
  const refresh = useRefresh();
  const [q, setQ] = useState("");
  const [scope, setScope] = useState("all");
  const removed = useMemo(() => new Set(data.removedSources.map((s) => s.id)), [data.removedSources]);
  const wsName = (id: string | null) => (id ? data.workspaces.find((w) => w.id === id)?.name ?? "Client" : "Company-wide");
  const needle = matchable(q);
  const facts = data.facts.filter((f) => f.status === "confirmed"
    && (scope === "all" || (scope === "company" ? !f.workspace_id : f.workspace_id === scope))
    && (!needle || matchable(`${f.label} ${f.value}`).includes(needle)));
  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" aria-hidden />
          <Input className="pl-8" placeholder="Search facts" aria-label="Search facts" value={q} maxLength={100} onChange={(e) => setQ(e.target.value)} />
        </div>
        <ScopeSelect value={scope} onChange={setScope} data={data} label="Scope filter" includeAll />
        <Button onClick={() => onAddFact({ section: "services", label: "", value: "", workspace_id: scopeId(scope) })}>Add a fact</Button>
      </div>
      {KNOWLEDGE_SECTIONS.map((s) => {
        const items = facts.filter((f) => f.section === s);
        if (!items.length && (needle || scope !== "all")) return null;
        return (
          <section key={s} className="border-b border-border pb-5">
            <h2 className="font-semibold">{SECTION_LABEL[s]} <span className="text-sm font-normal text-muted-foreground">({items.length})</span></h2>
            {items.length ? <div className="mt-3 space-y-3">{items.map((f) => <FactRow key={f.id} fact={f} scope={wsName(f.workspace_id)} badge={sourceBadge(f, removed)} onChanged={refresh} extra={<UsedThisWeek n={data.usedThisWeek?.[`fact:${f.id}`]} />} />)}</div>
              : <p className="mt-2 text-sm text-muted-foreground">Nothing confirmed yet.</p>}
          </section>
        );
      })}
      {!facts.length && (needle || scope !== "all") && <p className="text-sm text-muted-foreground">No facts match.</p>}
    </div>
  );
}

// ------------------------------------------------------------------ suggestions

export function SuggestionsTab({ data }: { data: KnowledgeData }) {
  const refresh = useRefresh();
  const confirmed = data.facts.filter((f) => f.status === "confirmed");
  const proposed = data.facts.filter((f) => f.status === "proposed");
  const wsName = (id: string | null) => (id ? data.workspaces.find((w) => w.id === id)?.name ?? "Client" : "Company-wide");
  const removed = new Set(data.removedSources.map((s) => s.id));
  const groups = new Map<string, Fact[]>();
  for (const f of proposed) groups.set(f.source_id ?? "legacy", [...(groups.get(f.source_id ?? "legacy") ?? []), f]);
  const title = (id: string) => id === "legacy" ? "Earlier website review" : data.sources.find((s) => s.id === id)?.title ?? data.removedSources.find((s) => s.id === id)?.title ?? "Source";
  const bulk = useMutation({
    mutationFn: (ids: string[]) => confirmSuggestions({ data: { ids } }),
    onSuccess: (r) => { toast.success(`${r.confirmed} confirmed`); refresh(); },
    onError: (e) => toast.error(errMsg(e)),
  });
  if (!proposed.length) return <p className="surface p-5 text-sm text-muted-foreground">No suggestions to review. Add a file, website, text or doc in the Library and Rover will propose facts with quotes.</p>;
  return (
    <div className="space-y-6">
      <p className="text-sm text-muted-foreground">Agents only use facts you confirm. Every suggestion carries a verbatim quote from its source.</p>
      {[...groups.entries()].map(([id, items]) => {
        const states = items.map((f) => ({ f, c: classifySuggestion(f, confirmed) }));
        const fresh = states.filter((s) => s.c.state !== "known").map((s) => s.f.id).slice(0, KNOWLEDGE_LIMITS.maxSuggestions);
        return (
          <section key={id} className="surface p-5">
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
              <h2 className="min-w-0 truncate font-semibold" title={title(id)}>{title(id)} <span className="text-sm font-normal text-muted-foreground">({items.length})</span></h2>
              {fresh.length > 0 && <Button size="sm" disabled={bulk.isPending} onClick={() => bulk.mutate(fresh)}>Confirm all {fresh.length} new</Button>}
            </div>
            <div className="mt-4 space-y-3">
              {states.map(({ f, c }) => (
                <FactRow key={f.id} fact={f} scope={wsName(f.workspace_id)} badge={`${SECTION_LABEL[f.section as KnowledgeSection] ?? f.section}${f.source_id && removed.has(f.source_id) ? " · source removed" : ""}`} onChanged={refresh}
                  extra={c.state === "known" ? <Badge variant="outline">Already known</Badge> : c.state === "conflict" ? <Badge variant="destructive" title={`Confirmed: ${c.value}`}>Conflicts with a confirmed fact</Badge> : null} />
              ))}
            </div>
          </section>
        );
      })}
    </div>
  );
}

// ------------------------------------------------------------------ library

const KIND_ICON = { upload: FileText, website: Globe, text: Type, doc: FileText } as const;
const KIND_LABEL = { upload: "File", website: "Website", text: "Pasted text", doc: "From workspace doc" } as const;

type AddResult = { status: "ready"; chunks: number; suggestions: number; note: string | null } | { status: "failed"; error: string };
function reportAdd(r: AddResult) {
  if (r.status === "failed") toast.error(r.error);
  else { toast.success(`Added: ${r.chunks} passage${r.chunks === 1 ? "" : "s"}, ${r.suggestions} suggestion${r.suggestions === 1 ? "" : "s"}`); if (r.note) toast.message(r.note); }
}

export function LibraryTab({ data }: { data: KnowledgeData }) {
  const refresh = useRefresh();
  const [scope, setScope] = useState("company");
  const [busy, setBusy] = useState<string | null>(null);
  const [urls, setUrls] = useState("");
  const [pages, setPages] = useState("2");
  const [paste, setPaste] = useState({ title: "", text: "" });
  const docs = useQuery({ queryKey: ["knowledge-docs"], queryFn: () => listImportableDocs() });
  const [docId, setDocId] = useState("");
  const ws = scopeId(scope);
  const go = async (label: string, fn: () => Promise<AddResult>) => {
    setBusy(label);
    try { reportAdd(await fn()); } catch (e) { toast.error(errMsg(e)); } finally { setBusy(null); refresh(); }
  };
  const uploadFiles = async (files: FileList | null) => {
    if (!files?.length) return;
    for (const file of [...files].slice(0, 10)) {
      const meta = checkUploadMeta(file.name, file.size);
      if (!meta.ok) { toast.error(`${file.name}: ${meta.reason}`); continue; }
      await go(`upload:${file.name}`, async () => {
        const t = await startKnowledgeUpload({ data: { name: file.name, size: file.size, workspace_id: ws } });
        const up = await supabase.storage.from("knowledge-files").uploadToSignedUrl(t.path, t.token, file, { contentType: file.type || "application/octet-stream" });
        if (up.error) throw new Error("The upload failed. Try again.");
        return processKnowledgeUpload({ data: { id: t.id } });
      });
    }
  };
  const open = async (id: string) => { try { const { url } = await getSourceFileUrl({ data: { id } }); window.open(url, "_blank", "noopener,noreferrer"); } catch (e) { toast.error(errMsg(e)); } };
  const del = useMutation({
    mutationFn: (id: string) => deleteKnowledgeSource({ data: { id } }),
    onSuccess: () => { toast.success("Source deleted. Confirmed facts were kept."); refresh(); },
    onError: (e) => toast.error(errMsg(e)),
  });
  const wsName = (id: string | null) => (id ? data.workspaces.find((w) => w.id === id)?.name ?? "Client" : "Company-wide");
  const u = data.usage;

  return (
    <div className="space-y-6">
      <section className="surface grid gap-4 p-5 sm:grid-cols-2" aria-label="Library usage">
        <div><p className="text-sm text-muted-foreground">Sources</p><p className="font-medium tabular-nums">{u.sources} / {u.maxSources}</p><Progress value={(u.sources / u.maxSources) * 100} className="mt-1 h-1.5" aria-label="Sources used" /></div>
        <div><p className="text-sm text-muted-foreground">Storage</p><p className="font-medium tabular-nums">{mb(u.bytes)} / {mb(u.maxBytes)}</p><Progress value={(u.bytes / u.maxBytes) * 100} className="mt-1 h-1.5" aria-label="Storage used" /></div>
        <p className="text-xs text-muted-foreground sm:col-span-2">Up to 20 new sources an hour. Files up to 10 MB each.</p>
      </section>

      <section className="surface space-y-4 p-5">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <h2 className="font-semibold">Add a source</h2>
          <ScopeSelect value={scope} onChange={setScope} data={data} />
        </div>
        <Tabs defaultValue="file">
          <TabsList className="flex h-auto flex-wrap">
            <TabsTrigger value="file">Upload file</TabsTrigger>
            <TabsTrigger value="website">Website</TabsTrigger>
            <TabsTrigger value="text">Paste text</TabsTrigger>
            <TabsTrigger value="doc">Workspace doc</TabsTrigger>
          </TabsList>
          <TabsContent value="file" className="space-y-2">
            <label className="flex cursor-pointer flex-col items-center gap-2 rounded-lg border border-dashed border-border p-6 text-center text-sm hover:border-primary/40">
              <Upload className="h-5 w-5 text-muted-foreground" aria-hidden />
              <span>Choose PDF, DOCX, TXT, MD or CSV files (up to 10 MB each)</span>
              <input type="file" multiple accept={ACCEPT_ATTR} className="sr-only" aria-label="Upload files" disabled={Boolean(busy)} onChange={(e) => { void uploadFiles(e.target.files); e.target.value = ""; }} />
            </label>
          </TabsContent>
          <TabsContent value="website" className="space-y-2">
            <Textarea aria-label="Website pages" placeholder={"https://youragency.com\nhttps://youragency.com/services"} rows={3} value={urls} onChange={(e) => setUrls(e.target.value)} />
            <div className="flex flex-wrap items-center gap-2">
              <Select value={pages} onValueChange={setPages}>
                <SelectTrigger aria-label="Pages to read" className="w-36"><SelectValue /></SelectTrigger>
                <SelectContent>{Array.from({ length: 10 }, (_, i) => String(i + 1)).map((n) => <SelectItem key={n} value={n}>{n} page{n === "1" ? "" : "s"}</SelectItem>)}</SelectContent>
              </Select>
              <Button disabled={!urls.trim() || Boolean(busy)} onClick={() => go("website", async () => addKnowledgeWebsite({ data: { urls: urls.split(/\s+/).filter(Boolean).slice(0, 10), pages: Number(pages), workspace_id: ws } }))}>
                {busy === "website" ? <><Loader2 className="mr-1 h-4 w-4 animate-spin" />Reading…</> : "Read pages"}
              </Button>
            </div>
            <p className="text-xs text-muted-foreground">Only pages on the same website as the first address are read, up to 10.</p>
          </TabsContent>
          <TabsContent value="text" className="space-y-2">
            <Input aria-label="Title" placeholder="Title, e.g. Sales call notes" maxLength={200} value={paste.title} onChange={(e) => setPaste({ ...paste, title: e.target.value })} />
            <Textarea aria-label="Text" rows={6} maxLength={KNOWLEDGE_LIMITS.maxPasteChars} value={paste.text} onChange={(e) => setPaste({ ...paste, text: e.target.value })} />
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs text-muted-foreground tabular-nums">{paste.text.length.toLocaleString()} / 50,000</span>
              <Button disabled={!paste.title.trim() || paste.text.trim().length < 20 || Boolean(busy)} onClick={() => go("text", async () => { const r = await addKnowledgeText({ data: { ...paste, workspace_id: ws } }); if (r.status === "ready") setPaste({ title: "", text: "" }); return r; })}>
                {busy === "text" ? <><Loader2 className="mr-1 h-4 w-4 animate-spin" />Adding…</> : "Add text"}
              </Button>
            </div>
          </TabsContent>
          <TabsContent value="doc" className="space-y-2">
            {docs.data?.length ? (
              <div className="flex flex-col gap-2 sm:flex-row">
                <Select value={docId} onValueChange={setDocId}>
                  <SelectTrigger aria-label="Workspace doc" className="sm:flex-1"><SelectValue placeholder="Choose a doc you can read" /></SelectTrigger>
                  <SelectContent>{docs.data.map((d) => <SelectItem key={d.id} value={d.id}>{d.title || "Untitled"}</SelectItem>)}</SelectContent>
                </Select>
                <Button disabled={!docId || Boolean(busy)} onClick={() => go("doc", async () => importKnowledgeDoc({ data: { docId, workspace_id: ws } }))}>{busy === "doc" ? "Importing…" : "Import snapshot"}</Button>
              </div>
            ) : <p className="text-sm text-muted-foreground">{docs.isLoading ? "Loading docs…" : "No workspace docs you can read yet."}</p>}
            <p className="text-xs text-muted-foreground">A snapshot is stored with a link back to the doc. Later edits to the doc aren't copied.</p>
          </TabsContent>
        </Tabs>
        {busy?.startsWith("upload:") && <p className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" />Processing {busy.slice(7)}…</p>}
      </section>

      <section className="space-y-3">
        <h2 className="font-semibold">Sources ({data.sources.length})</h2>
        {!data.sources.length && <p className="text-sm text-muted-foreground">No sources yet.</p>}
        <ul className="space-y-2">
          {data.sources.map((s) => {
            const Icon = KIND_ICON[s.kind as keyof typeof KIND_ICON] ?? FileText;
            return (
              <li key={s.id} className="surface flex flex-col gap-3 p-4 sm:flex-row sm:items-center" data-testid="source">
                <Icon className="hidden h-5 w-5 shrink-0 text-muted-foreground sm:block" aria-hidden />
                <div className="min-w-0 flex-1">
                  <p className="truncate font-medium" title={s.title}>{s.title}</p>
                  <p className="text-xs text-muted-foreground">
                    {KIND_LABEL[s.kind as keyof typeof KIND_LABEL] ?? s.kind} · {wsName(s.workspace_id)} · {format(new Date(s.created_at), "d MMM yyyy")}
                    {s.status === "ready" && ` · ${s.chars.toLocaleString()} characters · ${s.chunk_count} passages · ${s.suggestion_count} suggestions`}
                  </p>
                  <UsedThisWeek n={data.usedThisWeek?.[`source:${s.id}`]} />
                  {s.status === "failed" && <p className="mt-1 text-sm text-destructive">{s.error ?? "Processing failed."}</p>}
                </div>
                <div className="flex shrink-0 flex-wrap items-center gap-1">
                  <Badge variant={s.status === "failed" ? "destructive" : s.status === "ready" ? "secondary" : "outline"}>{s.status === "processing" ? "Processing" : s.status === "ready" ? "Ready" : "Failed"}</Badge>
                  {s.has_file && <Button size="sm" variant="ghost" onClick={() => open(s.id)} aria-label={`Download ${s.title}`}><Download className="h-4 w-4" /></Button>}
                  {s.status === "ready" && <PublishButton kind="source" id={s.id} />}
                  {s.kind === "doc" && s.url?.startsWith("/workspace?") && <Button size="sm" variant="ghost" asChild><a href={s.url}>Open doc</a></Button>}
                  {s.kind === "website" && s.url && /^https?:\/\//.test(s.url) && <Button size="sm" variant="ghost" asChild><a href={s.url} target="_blank" rel="noopener noreferrer nofollow" aria-label={`Open ${s.title}`}><ExternalLink className="h-4 w-4" /></a></Button>}
                  <Button size="sm" variant="ghost" aria-label={`Delete ${s.title}`} disabled={del.isPending} onClick={() => { if (window.confirm(`Delete “${s.title}”? Its file, passages and unconfirmed suggestions are removed. Confirmed facts stay.`)) del.mutate(s.id); }}><Trash2 className="h-4 w-4" /></Button>
                </div>
              </li>
            );
          })}
        </ul>
      </section>
    </div>
  );
}

// ------------------------------------------------------------------ ask

type AskOk = Extract<Awaited<ReturnType<typeof askKnowledge>>, { ok: true }>;

function AnswerText({ text }: { text: string }) {
  const parts = text.split(/(\[\d{1,2}\])/g);
  return <p className="whitespace-pre-wrap text-sm leading-relaxed">{parts.map((p, i) => /^\[\d{1,2}\]$/.test(p) ? <a key={i} href={`#cite-${p.slice(1, -1)}`} className="font-medium text-primary">{p}</a> : <span key={i}>{p}</span>)}</p>;
}

export function AskTab({ data, onAddFact }: { data: KnowledgeData; onAddFact: (d: FactDraft) => void }) {
  const [scope, setScope] = useState("company");
  const [question, setQuestion] = useState("");
  const [result, setResult] = useState<{ q: string; r: AskOk } | null>(null);
  const ask = useMutation({
    mutationFn: () => askKnowledge({ data: { question, workspace_id: scopeId(scope) } }),
    onSuccess: (r) => { if (r.ok) setResult({ q: question, r }); else toast.error(r.reason); },
    onError: (e) => toast.error(errMsg(e)),
  });
  return (
    <div className="space-y-5">
      <section className="surface space-y-3 p-5">
        <h2 className="font-semibold">Ask your knowledge</h2>
        <p className="text-sm text-muted-foreground">Test what Rover knows. Answers use only your confirmed facts and library, with numbered sources. Questions aren't saved.</p>
        <form className="flex flex-col gap-2 sm:flex-row" onSubmit={(e) => { e.preventDefault(); if (question.trim().length >= 3) ask.mutate(); }}>
          <Input aria-label="Question" placeholder="e.g. What does the SEO retainer cost?" maxLength={KNOWLEDGE_LIMITS.maxQuestion} value={question} onChange={(e) => setQuestion(e.target.value)} className="flex-1" />
          <ScopeSelect value={scope} onChange={setScope} data={data} label="Answer for" />
          <Button type="submit" disabled={question.trim().length < 3 || ask.isPending}>{ask.isPending ? <><Loader2 className="mr-1 h-4 w-4 animate-spin" />Asking…</> : "Ask"}</Button>
        </form>
      </section>
      {result && (
        <section className="surface space-y-4 p-5" aria-live="polite" data-testid="answer">
          <p className="text-xs text-muted-foreground">Q: {result.q}</p>
          {result.r.covered ? <AnswerText text={result.r.answer} /> : (
            <div className="space-y-3">
              <p className="text-sm font-medium">{result.r.answer}</p>
              <Button size="sm" variant="outline" onClick={() => onAddFact({ section: "faq", label: result.q.slice(0, 120), value: "", workspace_id: scopeId(scope) })}>Add as fact</Button>
            </div>
          )}
          {result.r.citations.length > 0 && (
            <ol className="space-y-2">
              {result.r.citations.map((c) => (
                <li key={c.n} id={`cite-${c.n}`} className="rounded-lg border border-border p-3 text-sm">
                  <div className="flex flex-wrap items-center gap-2"><span className="font-medium">[{c.n}]</span><span className="min-w-0 truncate" title={c.title}>{c.title}</span><Badge variant={c.kind === "fact" ? "secondary" : "outline"}>{c.label}</Badge></div>
                  <p className="mt-1 line-clamp-4 whitespace-pre-wrap text-muted-foreground">{c.text}</p>
                </li>
              ))}
            </ol>
          )}
        </section>
      )}
    </div>
  );
}
