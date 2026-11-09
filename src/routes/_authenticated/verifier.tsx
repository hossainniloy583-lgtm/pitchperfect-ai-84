import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { RulebookPanel, ProofPanel, ProofForm, PROOF_LABEL } from "@/components/verifier-panels";
import { CourtStats } from "@/components/court-stats";
import { PROOF_FOR_RULE, type ProofKind } from "@/lib/verify/rules";
import { listProof } from "@/lib/verify.functions";
import { fixWithKnowledge, proposeKnowledgeFact } from "@/lib/knowledge.functions";
import { KnowledgeReceipt } from "@/components/knowledge-receipt";
import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { formatDistanceToNow } from "date-fns";
import { ArrowLeft, ArrowUpRight, Bot, Check, CircleAlert, CircleCheck, CircleHelp, FileText, Inbox, Megaphone, Repeat, RefreshCw, Search, ShieldCheck, Sparkles, Undo2, X, BookOpen, KeyRound, TriangleAlert, Paperclip, Plus } from "lucide-react";
import { toast } from "sonner";
import { AppShell } from "@/components/app-shell";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import { listDocket, getCase, courtDecide } from "@/lib/verify.functions";
import { caseLinks, filterDocket, ruleLabel, sentenceSupport, SOURCE_LABEL, type DocketFilter, type CourtVerdict, type SourceKind, type Finding } from "@/lib/verify/verify";
import { freshness, STATUS_LABEL, type EvidenceItem } from "@/lib/evidence";
import { resolveAgent } from "@/lib/agents/identity";

export const Route = createFileRoute("/_authenticated/verifier")({
  head: () => ({ meta: [
    { title: "Verifier court — Rover" },
    { name: "description", content: "One review room for every draft, proposal and agent action before it leaves Rover." },
    { name: "robots", content: "noindex" },
    { property: "og:title", content: "Verifier court — Rover" },
    { property: "og:description", content: "Sentence-by-sentence evidence checks and approvals for everything Rover produces." },
    { property: "og:type", content: "website" },
    { name: "twitter:card", content: "summary" },
  ] }),
  validateSearch: (s: Record<string, unknown>): { tab?: "docket" | "rulebook" | "proof" | "stats"; rule?: string; case?: string } => ({
    ...(s["tab"] === "rulebook" || s["tab"] === "proof" || s["tab"] === "stats" ? { tab: s["tab"] } : {}),
    ...(typeof s["rule"] === "string" ? { rule: s["rule"].slice(0, 80) } : {}),
    ...(typeof s["case"] === "string" ? { case: s["case"].slice(0, 64) } : {}),
  }),
  component: VerifierCourt,
});
const TABS = [{ id: "docket", label: "Docket" }, { id: "rulebook", label: "Rulebook" }, { id: "proof", label: "Proof library" }, { id: "stats", label: "Stats" }] as const;

const VERDICT: Record<CourtVerdict, { label: string; cls: string; Icon: typeof Check }> = {
  pass: { label: "Pass", cls: "text-success border-success/30", Icon: CircleCheck },
  pass_with_warnings: { label: "Warnings", cls: "text-warning border-warning/40", Icon: TriangleAlert },
  revision_required: { label: "Revision required", cls: "text-destructive border-destructive/30", Icon: CircleAlert },
  insufficient_evidence: { label: "Insufficient evidence", cls: "text-destructive border-destructive/30", Icon: CircleHelp },
};
const SOURCE_ICON: Record<SourceKind, typeof Check> = { mission_artifact: Bot, outreach_message: Megaphone, routine_output: Repeat, playbook_output: BookOpen, proposal: FileText, action_approval: KeyRound };
const FILTERS: { id: DocketFilter; label: string }[] = [{ id: "needs_you", label: "Needs you" }, { id: "failed", label: "Failed" }, { id: "warnings", label: "Warnings" }, { id: "auto_passed", label: "Auto-passed" }, { id: "decided", label: "Decided" }];

function VerdictPill({ v }: { v: CourtVerdict }) {
  const s = VERDICT[v];
  return <span className={cn("inline-flex items-center gap-1 rounded-full border px-2 py-0.5 font-mono text-[10px] uppercase tracking-wide", s.cls)}><s.Icon className="size-3" aria-hidden />{s.label}</span>;
}
function AgentDot({ id }: { id: string | null }) {
  if (!id) return null;
  const a = resolveAgent(id);
  return <span title={a.name} className="grid size-6 shrink-0 place-items-center rounded-md" style={{ background: `color-mix(in oklab, ${a.color} 14%, var(--card))`, color: a.color }}><Bot className="size-3.5" aria-hidden /><span className="sr-only">{a.name}</span></span>;
}

function VerifierCourt() {
  const { tab = "docket", rule } = Route.useSearch();
  const navigate = useNavigate({ from: "/verifier" });
  return <AppShell title="Verifier court" subtitle="Everything that leaves Rover is reviewed here">
    <div role="tablist" aria-label="Court sections" className="mb-5 flex gap-1 border-b border-border">{TABS.map((t) => <button key={t.id} role="tab" aria-selected={tab === t.id} onClick={() => navigate({ search: t.id === "docket" ? {} : { tab: t.id } })} className={cn("-mb-px border-b-2 px-3 py-2 text-sm", tab === t.id ? "border-primary font-medium text-primary" : "border-transparent text-muted-foreground hover:text-foreground")}>{t.label}</button>)}</div>
    {tab === "rulebook" ? <RulebookPanel focus={rule ?? null} /> : tab === "proof" ? <ProofPanel /> : tab === "stats" ? <CourtStats /> : <Docket />}
  </AppShell>;
}

function Docket() {
  const fetchDocket = useServerFn(listDocket);
  const { data, isPending, isError, refetch, isFetching } = useQuery({ queryKey: ["court-docket"], queryFn: () => fetchDocket() });
  const [filter, setFilter] = useState<DocketFilter>("needs_you");
  const [q, setQ] = useState("");
  const caseParam = Route.useSearch().case ?? null;
  const [openId, setOpenId] = useState<string | null>(caseParam);
  const rows = useMemo(() => filterDocket(data?.rows ?? [], filter, q), [data, filter, q]);
  const pendingCount = (data?.rows ?? []).filter((r) => r.status === "pending").length;

  return <>
    <div className="mb-3 flex justify-end"><Button variant="outline" size="icon" aria-label="Refresh docket" onClick={() => refetch()} disabled={isFetching}><RefreshCw className={cn("size-4", isFetching && "animate-spin")} /></Button></div>
    {isPending ? <div className="space-y-3">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-20 w-full rounded-2xl" />)}</div>
      : isError ? <div className="flex items-center gap-3 text-destructive"><CircleAlert className="size-5" /><p>The docket could not be loaded.</p><Button variant="outline" onClick={() => refetch()}>Try again</Button></div>
      : <div className="grid gap-4 min-[900px]:grid-cols-[minmax(300px,380px)_minmax(0,1fr)]">
        <section aria-label="Docket" className={cn("min-w-0", openId && "max-[899px]:hidden")}>
          <div className="relative mb-3"><Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" /><Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search drafts or prospects" className="pl-9" aria-label="Search docket" /></div>
          <div role="tablist" aria-label="Docket filter" className="mb-3 flex flex-wrap gap-1.5">{FILTERS.map((f) => <button key={f.id} role="tab" aria-selected={filter === f.id} onClick={() => setFilter(f.id)} className={cn("rounded-full border px-3 py-1 text-xs", filter === f.id ? "border-primary bg-accent text-primary" : "border-border text-muted-foreground hover:text-foreground")}>{f.label}</button>)}</div>
          {pendingCount === 0 && filter === "needs_you" ? <div className="surface flex flex-col items-center p-8 text-center"><span className="mb-3 grid size-11 place-items-center rounded-full bg-accent text-primary"><ShieldCheck className="size-5" /></span><h2 className="font-semibold">Nothing waiting</h2><p className="mt-1 text-sm text-muted-foreground">Rover checked {data?.stats.checkedToday ?? 0} items today; {data?.stats.passedToday ?? 0} passed automatically.</p></div>
            : rows.length === 0 ? <p className="py-10 text-center text-sm text-muted-foreground">No cases match.</p>
            : <ul className="space-y-2">{rows.map((r) => { const Icon = SOURCE_ICON[r.source_kind]; return <li key={r.id}><button onClick={() => setOpenId(r.id)} aria-current={openId === r.id} className={cn("surface w-full p-3 text-left transition-colors", openId === r.id ? "border-primary" : "hover:border-primary/40")}>
              <div className="flex items-center gap-2"><span className="shell-label inline-flex items-center gap-1 text-muted-foreground"><Icon className="size-3" aria-hidden />{SOURCE_LABEL[r.source_kind]}</span><span className="ml-auto"><VerdictPill v={r.verdict} /></span></div>
              <div className="mt-2 flex items-start gap-2"><AgentDot id={r.author_agent} /><div className="min-w-0 flex-1"><p className="truncate text-sm font-medium">{r.title}</p><p className="truncate text-xs text-muted-foreground">{r.prospect ?? "Account-wide"} · {formatDistanceToNow(new Date(r.checked_at), { addSuffix: true })}</p></div></div>
              {(r.criticals > 0 || r.warnings > 0) && <p className="mt-2 flex gap-3 font-mono text-[10px] uppercase"><span className={r.criticals ? "text-destructive" : "text-muted-foreground"}>{r.criticals} critical</span><span className={r.warnings ? "text-warning" : "text-muted-foreground"}>{r.warnings} warning</span></p>}
            </button></li>; })}</ul>}
        </section>
        <section aria-label="Case" className={cn("min-w-0", !openId && "max-[899px]:hidden")}>
          {openId ? <CaseView id={openId} onBack={() => setOpenId(null)} onMoved={(id) => setOpenId(id)} /> : <div className="surface hidden h-full min-h-64 place-items-center p-8 text-center text-sm text-muted-foreground min-[900px]:grid"><div><Inbox className="mx-auto mb-2 size-6" />Pick a case from the docket.</div></div>}
        </section>
      </div>}
  </>;
}

const TONE = {
  supported: { cls: "bg-success/10 decoration-success", Icon: CircleCheck, label: "Supported by evidence" },
  inference: { cls: "bg-warning/10 decoration-warning", Icon: TriangleAlert, label: "Inference or warning" },
  unsupported: { cls: "bg-destructive/10 decoration-destructive", Icon: CircleAlert, label: "Critical or unsupported" },
  neutral: { cls: "", Icon: null, label: "No claim" },
} as const;

const CLAIM_RULES = new Set(["unproven_result", "unproven_client", "price_not_in_offers"]);
function CaseView({ id, onBack, onMoved }: { id: string; onBack: () => void; onMoved: (id: string) => void }) {
  const [fix, setFix] = useState<{ rewrite: string; needsProof: boolean; used: string[] } | null>(null);
  const [fixing, setFixing] = useState(false);
  const qc = useQueryClient();
  const fetchCase = useServerFn(getCase);
  const decide = useServerFn(courtDecide);
  const { data, isPending, isError } = useQuery({ queryKey: ["court-case", id], queryFn: () => fetchCase({ data: { id } }) });
  const [sel, setSel] = useState<number | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [note, setNote] = useState("");
  const [overrule, setOverrule] = useState<{ id: string; reason: string } | null>(null);
  const [attach, setAttach] = useState<{ id: string; kinds: ProofKind[]; adding: boolean } | null>(null);
  const navigate = useNavigate({ from: "/verifier" });
  const fetchProof = useServerFn(listProof);
  const proof = useQuery({ queryKey: ["proof"], queryFn: () => fetchProof(), enabled: !!attach });
  const act = useMutation({
    mutationFn: (v: { action: "approve" | "reject" | "send_back" | "overrule" | "edit" | "recheck" | "attach_proof" | "recheck_evidence"; body?: string; findingId?: string; proofId?: string; note?: string; ai?: boolean }) => decide({ data: { id, ...v } }),
    onSuccess: (r, v) => {
      const resolved = (r as { resolved?: boolean }).resolved;
      if (v.action === "attach_proof" && resolved === false) toast.error("Proof attached, but the finding is still open.");
      else toast.success({ approve: "Approved", reject: "Rejected", send_back: "Sent back to the writer", overrule: "Warning overruled", edit: "Saved and re-checked", recheck: "Re-checked", attach_proof: "Proof attached — finding resolved", recheck_evidence: "Evidence re-captured and re-checked" }[v.action]);
      setAttach(null);
      if ((r as { note?: string | null }).note) toast.message((r as { note: string }).note);
      setEditing(null); setOverrule(null); setNote("");
      qc.invalidateQueries({ queryKey: ["court-docket"] });
      qc.invalidateQueries({ queryKey: ["court-case", id] });
      const nid = (r as { id?: string }).id; if (nid && nid !== id) onMoved(nid);
    },
    onError: (e) => toast.error(e instanceof Error ? e.message.replace(/^CLAIMS_UNVERIFIED:\s*/, "") : "Action failed."),
  });
  if (isPending) return <Skeleton className="h-96 w-full rounded-2xl" />;
  if (isError || !data) return <div className="surface p-6 text-sm text-destructive">This case could not be loaded.</div>;
  const v = data.verification as { source_kind: SourceKind; verdict: CourtVerdict; rounds: number; author_agent: string | null; checked_at: string; prospect_id: string | null; mission_id: string | null; status: string; title: string; ai_checked: boolean; ai_status: string; rulebook_version: number; decision_note: string | null };
  const findings = data.findings as (Finding & { id: string })[];
  const evidence = data.evidence as EvidenceItem[];
  const sentences = (data.verification.sentences as { index: number; text: string; evidence_ids: string[] }[]) ?? [];
  const support = sentenceSupport(sentences.map((s) => s.text), findings, Object.fromEntries(sentences.map((s) => [s.index, s.evidence_ids])), evidence);
  const links = caseLinks(v);
  const pending = v.status === "pending";
  const isAction = v.source_kind === "action_approval";
  const canSendBack = !isAction && v.source_kind !== "outreach_message";
  const selFindings = sel === null ? [] : findings.filter((f) => f.sentence_index === sel);
  const wholeFindings = findings.filter((f) => f.sentence_index === null);
  const hasStale = findings.some((f) => f.resolved === "open" && (f.rule === "stale_evidence" || f.rule === "stale_evidence_critical"));
  const AI_LABEL: Record<string, string> = { done: "AI checked", not_run: "AI not run yet", pending_budget: "AI check pending (budget)", pending_paused: "AI check pending (paused)", failed: "AI check failed" };
  const selEvidence = sel === null ? [] : evidence.filter((e) => support[sel]?.evidence_ids.includes(e.id));
  const applySuggestion = (f: Finding) => {
    if (!f.suggestion) return;
    act.mutate({ action: "edit", body: data.body.replace(f.sentence, f.suggestion) });
  };

  const runFix = async () => {
    setFixing(true);
    try { const r = await fixWithKnowledge({ data: { verificationId: id } }); if (r.ok) setFix({ rewrite: r.rewrite, needsProof: r.needsProof, used: r.used }); else toast.error(r.reason); }
    catch (e) { toast.error(e instanceof Error ? e.message : "Couldn't rewrite."); } finally { setFixing(false); }
  };
  const markTrue = async (f: Finding) => {
    const value = window.prompt("Add as fact (it lands in Knowledge → Suggestions for you to confirm):", f.sentence);
    if (!value?.trim()) return;
    try { await proposeKnowledgeFact({ data: { origin: "verifier", ref: id, section: f.rule === "unproven_client" || f.rule === "unproven_result" ? "proof" : "services", label: f.sentence.slice(0, 120), value: value.trim().slice(0, 2000), quote: f.sentence.slice(0, 600) } }); toast.success("Added to Knowledge suggestions"); }
    catch (e) { toast.error(e instanceof Error ? e.message : "Couldn't add it."); }
  };
  const renderFinding = (f: Finding & { id: string }) => <div key={f.id} className="space-y-1 text-sm">
            <p className={cn("font-medium", f.severity === "critical" ? "text-destructive" : f.severity === "info" ? "text-muted-foreground" : "text-warning")}>{f.severity === "critical" ? "Critical" : f.severity === "info" ? "Reminder" : "Warning"} · <button type="button" className="underline-offset-2 hover:underline" onClick={() => navigate({ search: { tab: "rulebook", rule: f.rule } })}>{ruleLabel(f.rule)}</button>{f.origin === "ai" && <span className="ml-1 font-mono text-[10px] text-muted-foreground">AI</span>}</p>
            <p className="text-muted-foreground">{f.reason}</p>
            {f.resolved === "overruled" && <p className="text-xs text-muted-foreground">Overruled: {(f as { overrule_reason?: string }).overrule_reason}</p>}
            {f.suggestion && <p className="text-sm">Suggested: “{f.suggestion}”</p>}
            {pending && f.resolved === "open" && <div className="flex flex-wrap gap-2 pt-1">{f.suggestion && <Button size="sm" variant="outline" onClick={() => applySuggestion(f)} disabled={act.isPending}><Sparkles className="mr-1 size-3.5" />Apply suggestion</Button>}{f.severity === "warning" && <Button size="sm" variant="ghost" onClick={() => setOverrule({ id: f.id, reason: "" })}>Overrule warning</Button>}{PROOF_FOR_RULE[f.rule] && <Button size="sm" variant="outline" onClick={() => setAttach({ id: f.id, kinds: PROOF_FOR_RULE[f.rule]!, adding: false })}><Paperclip className="mr-1 size-3.5" />Attach proof</Button>}{(f.rule === "stale_evidence" || f.rule === "stale_evidence_critical") && <Button size="sm" variant="outline" onClick={() => act.mutate({ action: "recheck_evidence" })} disabled={act.isPending}><RefreshCw className="mr-1 size-3.5" />Re-check evidence</Button>}{CLAIM_RULES.has(f.rule) && <><Button size="sm" variant="outline" disabled={fixing} onClick={runFix}><Sparkles className="mr-1 size-3.5" />{fixing ? "Rewriting…" : "Fix with knowledge"}</Button><Button size="sm" variant="ghost" onClick={() => markTrue(f)}>This is true</Button></>}</div>}
            {attach?.id === f.id && <div className="space-y-2 rounded-xl border border-border p-3">
              <p className="text-xs text-muted-foreground">Pick {attach.kinds.map((k) => PROOF_LABEL[k].toLowerCase()).join(" or ")} proof. Rover re-checks and resolves this only if the rule now passes.</p>
              {attach.adding ? <ProofForm kinds={attach.kinds} onSaved={(pid) => act.mutate({ action: "attach_proof", findingId: f.id, proofId: pid })} onCancel={() => setAttach({ ...attach, adding: false })} /> : <>
                {(proof.data ?? []).filter((p) => attach.kinds.includes(p.kind as ProofKind)).map((p) => <button key={p.id} type="button" disabled={act.isPending} onClick={() => act.mutate({ action: "attach_proof", findingId: f.id, proofId: p.id })} className="block w-full rounded-lg border border-border px-3 py-2 text-left text-sm hover:border-primary/40"><span className="shell-label mr-2 text-muted-foreground">{PROOF_LABEL[p.kind as ProofKind]}</span>{p.title}{p.metric && <span className="ml-2 font-mono text-xs text-primary">{p.metric}</span>}</button>)}
                {proof.isFetched && !(proof.data ?? []).some((p) => attach.kinds.includes(p.kind as ProofKind)) && <p className="text-xs text-muted-foreground">No matching proof yet.</p>}
                <div className="flex gap-2"><Button size="sm" variant="outline" onClick={() => setAttach({ ...attach, adding: true })}><Plus className="mr-1 size-3.5" />Add new proof</Button><Button size="sm" variant="ghost" onClick={() => setAttach(null)}>Cancel</Button></div>
              </>}
            </div>}
            {overrule?.id === f.id && <div className="space-y-2 pt-1"><Textarea value={overrule.reason} onChange={(e) => setOverrule({ id: f.id, reason: e.target.value })} placeholder="Why is this fine? (at least 10 characters)" rows={2} aria-label="Overrule reason" /><Button size="sm" onClick={() => act.mutate({ action: "overrule", findingId: f.id, note: overrule.reason })} disabled={act.isPending || overrule.reason.trim().length < 10}>Confirm overrule</Button></div>}
          </div>;

  return <article className="surface p-4 sm:p-5">
    <Button variant="ghost" size="sm" className="mb-3 min-[900px]:hidden" onClick={onBack}><ArrowLeft className="mr-1 size-4" />Docket</Button>
    <header className="border-b border-border pb-4">
      <div className="flex flex-wrap items-center gap-2"><VerdictPill v={v.verdict} /><span className="shell-label text-muted-foreground">{SOURCE_LABEL[v.source_kind]}</span><span className="shell-label text-muted-foreground">Round {v.rounds}</span>{!isAction && <span className={cn("shell-label", v.ai_status === "done" ? "text-muted-foreground" : "text-warning")}>{AI_LABEL[v.ai_status] ?? v.ai_status}</span>}<button type="button" className="shell-label text-muted-foreground underline-offset-2 hover:underline" onClick={() => navigate({ search: { tab: "rulebook" } })}>Rulebook v{v.rulebook_version}</button>{!pending && <span className="shell-label text-muted-foreground">{v.status.replace("_", " ")}</span>}</div>
      <h2 className="mt-2 break-words text-lg font-semibold">{v.title}</h2>
      <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-muted-foreground"><AgentDot id={v.author_agent} />{v.author_agent ? resolveAgent(v.author_agent).name : "Rover"} · {data.prospect ?? "Account-wide"} · checked {formatDistanceToNow(new Date(v.checked_at), { addSuffix: true })}</div>
      {links.length > 0 && <div className="mt-3 flex flex-wrap gap-2">{links.map((l) => <Button key={l.label} asChild variant="outline" size="sm"><Link to={l.to as never} params={l.params as never}>{l.label}<ArrowUpRight className="ml-1 size-3.5" /></Link></Button>)}</div>}
      {data.stale && <p className="mt-3 text-sm text-warning">The draft changed after this check. Re-check before approving.</p>}
      {v.decision_note && <p className="mt-2 text-xs text-muted-foreground">{v.decision_note}</p>}
    </header>

    {isAction ? <div className="space-y-3 py-4 text-sm">
      <div><p className="shell-label text-muted-foreground">What will happen</p><p className="mt-1">{data.action?.what}</p></div>
      <div><p className="shell-label text-muted-foreground">Cost</p><p className="mt-1">{data.action?.cost ? `Up to ${data.action.cost} credit (charged only on success)` : "No credits"}</p></div>
      <div><p className="shell-label text-muted-foreground">Why the agent wants it</p><p className="mt-1 whitespace-pre-wrap break-words text-muted-foreground">{data.action?.why || "No reason given."}</p></div>
    </div> : editing !== null ? <div className="py-4"><Textarea value={editing} onChange={(e) => setEditing(e.target.value)} rows={10} aria-label="Edit draft" /><div className="mt-2 flex gap-2"><Button size="sm" onClick={() => act.mutate({ action: "edit", body: editing })} disabled={act.isPending || !editing.trim()}>Save & re-check</Button><Button size="sm" variant="ghost" onClick={() => setEditing(null)}>Cancel</Button></div></div>
      : <div className="py-4">
        <ul className="mb-3 flex flex-wrap gap-3 text-[11px] text-muted-foreground" aria-label="Legend">{(["supported", "inference", "unsupported"] as const).map((t) => { const T = TONE[t]; return <li key={t} className="flex items-center gap-1"><span className={cn("inline-flex size-4 items-center justify-center rounded", T.cls)}>{T.Icon && <T.Icon className="size-3" aria-hidden />}</span>{T.label}</li>; })}</ul>
        <p className="leading-7">{support.map((s) => { const T = TONE[s.tone]; return <span key={s.index}><button type="button" onClick={() => setSel(sel === s.index ? null : s.index)} aria-pressed={sel === s.index} aria-label={`Sentence ${s.index + 1}: ${T.label}`} className={cn("rounded px-0.5 text-left underline-offset-4 focus-visible:outline-2 focus-visible:outline-primary", T.cls, s.tone !== "neutral" && "underline decoration-2", sel === s.index && "ring-1 ring-primary")}>{T.Icon && <T.Icon className="mr-0.5 inline size-3 align-[-1px]" aria-hidden />}{s.text}</button>{" "}</span>; })}</p>
        {sentences.length === 0 && <p className="text-sm text-muted-foreground">No sentences to check.</p>}
        {wholeFindings.length > 0 && <div className="mt-4 space-y-3 rounded-2xl border border-border p-4"><p className="shell-label text-muted-foreground">Whole draft</p>{wholeFindings.map(renderFinding)}</div>}
        {fix && <div className="mt-4 space-y-2 rounded-2xl border border-primary/30 p-4" data-testid="fix-with-knowledge"><p className="shell-label text-muted-foreground">Rewrite using only your knowledge</p><p className="whitespace-pre-wrap text-sm">{fix.rewrite}</p>{fix.needsProof && <p className="text-xs text-warning">Some claims need proof — use Attach proof.</p>}<KnowledgeReceipt ids={fix.used} /><div className="flex flex-wrap gap-2">{pending && <Button size="sm" onClick={() => { act.mutate({ action: "edit", body: fix.rewrite }); setFix(null); }} disabled={act.isPending || !fix.rewrite.trim()}>Use this rewrite</Button>}<Button size="sm" variant="ghost" onClick={() => setFix(null)}>Dismiss</Button></div></div>}
        {hasStale && pending && <p className="mt-3 text-xs text-muted-foreground">Some evidence is old. “Re-check evidence” re-captures the website (uses one AI step).</p>}
        {sel !== null && <div className="mt-4 space-y-3 rounded-2xl border border-border p-4" aria-live="polite">
          <p className="shell-label text-muted-foreground">Sentence {sel + 1}</p>
          {selFindings.map(renderFinding)}
          {selEvidence.map((e) => { const fr = freshness(e.fetched_at); return <div key={e.id} className="rounded-xl border border-border p-3 text-sm">
            <div className="flex flex-wrap items-center gap-2"><span className="shell-label text-muted-foreground">{STATUS_LABEL[e.status]}</span><span className={cn("rounded-full border px-2 font-mono text-[10px] uppercase", fr === "fresh" ? "text-success" : fr === "aging" ? "text-warning" : fr === "stale" ? "text-destructive" : "text-muted-foreground")}>{fr}</span></div>
            <p className="mt-1">{e.text}</p>
            {e.excerpt && <blockquote className="mt-1 border-l-2 border-border pl-2 text-muted-foreground">“{e.excerpt}”</blockquote>}
            <p className="mt-1 text-xs text-muted-foreground">{e.url ? <a href={e.url} target="_blank" rel="noreferrer noopener" className="underline">{e.publisher ?? "Source"}</a> : "No source link"}{e.fetched_at && ` · captured ${new Date(e.fetched_at).toLocaleDateString()}`}</p>
          </div>; })}
          {selFindings.length === 0 && selEvidence.length === 0 && <p className="text-sm text-muted-foreground">No finding and no linked evidence for this sentence.</p>}
        </div>}
      </div>}

    {pending && <footer className="space-y-3 border-t border-border pt-4">
      {!data.gate.allowed && <p className="text-sm text-destructive">{data.gate.reason}</p>}
      <Textarea value={note} onChange={(e) => setNote(e.target.value)} rows={2} placeholder={canSendBack ? "Note for the writer or reason (optional)" : "Reason (optional)"} aria-label="Decision note" />
      <div className="flex flex-wrap gap-2">
        <Button size="sm" onClick={() => act.mutate({ action: "approve" })} disabled={act.isPending || !data.gate.allowed} title={data.gate.allowed ? undefined : data.gate.reason}><Check className="mr-1 size-3.5" />Approve</Button>
        {!isAction && <Button size="sm" variant="outline" onClick={() => setEditing(data.body)} disabled={act.isPending}>Edit</Button>}
        {!isAction && <Button size="sm" variant="outline" onClick={() => act.mutate({ action: "recheck", ai: true })} disabled={act.isPending}><RefreshCw className="mr-1 size-3.5" />Re-check</Button>}
        {canSendBack && <Button size="sm" variant="outline" onClick={() => act.mutate({ action: "send_back", note })} disabled={act.isPending}><Undo2 className="mr-1 size-3.5" />Send back</Button>}
        <Button size="sm" variant="ghost" className="text-destructive" onClick={() => act.mutate({ action: "reject", note })} disabled={act.isPending}><X className="mr-1 size-3.5" />Reject</Button>
      </div>
    </footer>}
  </article>;
}
