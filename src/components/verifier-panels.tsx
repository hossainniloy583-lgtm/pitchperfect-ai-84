import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Lock, Plus, Trash2, Paperclip, ExternalLink, FileUp } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import { supabase } from "@/integrations/supabase/client";
import { CopyFromPersonal } from "@/components/copy-from-personal";
import { getRulebook, setBuiltinRule, saveCustomRule, deleteCustomRule, listProof, saveProof, deleteProof, proofFileUrl } from "@/lib/verify.functions";
import { setAiMode } from "@/lib/court-phase3.functions";
import { PROOF_FILE_TYPES, PROOF_KINDS, PROOF_MAX_BYTES, type ProofKind } from "@/lib/verify/rules";

const err = (e: unknown) => toast.error(e instanceof Error ? e.message : "Something went wrong.");
const SEV = { critical: "text-destructive border-destructive/30", warning: "text-warning border-warning/40", info: "text-muted-foreground border-border" } as const;
function Sev({ s }: { s: keyof typeof SEV }) { return <span className={cn("rounded-full border px-2 py-0.5 font-mono text-[10px] uppercase", SEV[s])}>{s}</span>; }

const CUSTOM_LABEL: Record<string, string> = { banned_phrase: "Banned phrases", required_phrase: "Required phrase", max_words: "Maximum words", no_price_first_touch: "No price in a first message", no_emoji: "No emoji" };
const SCOPE_LABEL: Record<string, string> = { email_first_touch: "First emails", all_emails: "All emails", proposals: "Proposals" };

const AI_MODES = [{ id: "on_open", label: "On open (default)" }, { id: "always", label: "Always" }, { id: "before_send", label: "Only before sending" }] as const;
function AiModeSelect({ current, onSaved }: { current: string; onSaved: () => void }) {
  const save = useServerFn(setAiMode);
  const [pending, setPending] = useState(false);
  return <div className="mt-3 flex flex-wrap gap-2">{AI_MODES.map((m) => <Button key={m.id} size="sm" variant={current === m.id ? "default" : "outline"} disabled={pending} onClick={async () => { setPending(true); try { await save({ data: { mode: m.id } }); onSaved(); } catch (e) { err(e); } finally { setPending(false); } }} aria-pressed={current === m.id}>{m.label}</Button>)}</div>;
}

export function RulebookPanel({ focus }: { focus?: string | null }) {
  const qc = useQueryClient();
  const fetch = useServerFn(getRulebook), setB = useServerFn(setBuiltinRule), saveC = useServerFn(saveCustomRule), delC = useServerFn(deleteCustomRule);
  const { data, isPending } = useQuery({ queryKey: ["rulebook"], queryFn: () => fetch() });
  const done = () => { qc.invalidateQueries({ queryKey: ["rulebook"] }); toast.success("Rulebook updated"); };
  const builtin = useMutation({ mutationFn: (v: { rule: string; enabled?: boolean; severity?: "warning" | "critical" }) => setB({ data: v }), onSuccess: done, onError: err });
  const custom = useMutation({ mutationFn: (v: { id?: string; kind: string; config: unknown; severity: string; enabled?: boolean }) => saveC({ data: v }), onSuccess: () => { done(); setDraft(null); }, onError: err });
  const remove = useMutation({ mutationFn: (id: string) => delC({ data: { id } }), onSuccess: done, onError: err });
  const [draft, setDraft] = useState<{ kind: string; phrases: string; scope: string; max: string; severity: string } | null>(null);
  if (isPending || !data) return <Skeleton className="h-96 w-full rounded-2xl" />;
  const submit = () => {
    if (!draft) return;
    const phrases = draft.phrases.split("\n").map((p) => p.trim()).filter(Boolean);
    const config = draft.kind === "banned_phrase" ? { phrases } : draft.kind === "required_phrase" ? { phrases, scope: draft.scope } : draft.kind === "max_words" ? { max: Number(draft.max) } : {};
    custom.mutate({ kind: draft.kind, config, severity: draft.severity });
  };
  return <div className="space-y-6">
    <section className="surface p-4 sm:p-5">
      <h2 className="font-semibold">AI double-check</h2>
      <p className="mt-1 text-sm text-muted-foreground">Rule checks are free and always run. The AI Verifier adds a second opinion and uses one AI step per draft version.</p>
      <AiModeSelect current={data.aiMode} onSaved={done} />
    </section>
    <section className="surface p-4 sm:p-5">
      <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2"><h2 className="font-semibold">Built-in rules</h2><span className="shell-label text-muted-foreground">Rulebook v{data.version}</span></div>
      <p className="mb-4 text-sm text-muted-foreground">Criticals are locked on. Warnings can be switched off or raised to critical. Changes apply to new checks only.</p>
      <ul className="divide-y divide-border">{data.builtins.map((r) => {
        const o = data.overrides[r.id] ?? {};
        const enabled = o.enabled !== false;
        const sev = r.severity === "warning" && o.severity === "critical" ? "critical" : r.severity;
        return <li key={r.id} id={`rule-${r.id}`} className={cn("grid gap-2 py-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center", focus === r.id && "rounded-xl bg-accent px-2")}>
          <div className="min-w-0"><div className="flex flex-wrap items-center gap-2"><p className="text-sm font-medium">{r.name}</p><Sev s={sev} />{r.locked && <span className="inline-flex items-center gap-1 text-xs text-muted-foreground" title={r.lockReason}><Lock className="size-3" aria-hidden />Locked</span>}</div><p className="mt-0.5 text-xs text-muted-foreground">e.g. “{r.example}”{r.locked && <> · {r.lockReason}</>}</p></div>
          <div className="flex items-center gap-3">
            {r.severity === "warning" && <label className="flex items-center gap-1.5 text-xs text-muted-foreground"><Switch checked={sev === "critical"} disabled={!enabled || builtin.isPending} onCheckedChange={(c) => builtin.mutate({ rule: r.id, severity: c ? "critical" : "warning" })} aria-label={`Treat ${r.name} as critical`} />Critical</label>}
            <Switch checked={r.locked || enabled} disabled={r.locked || builtin.isPending} onCheckedChange={(c) => builtin.mutate({ rule: r.id, enabled: c })} aria-label={`${r.name} on`} />
          </div>
        </li>;
      })}</ul>
    </section>
    <section className="surface p-4 sm:p-5">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2"><div><h2 className="font-semibold">Your rules</h2><p className="text-sm text-muted-foreground">{data.custom.length} of {data.limit} on your {data.plan} plan. Your rules can only add checks.</p></div>
        <Button size="sm" variant="outline" disabled={data.custom.length >= data.limit} onClick={() => setDraft({ kind: "banned_phrase", phrases: "", scope: "email_first_touch", max: "150", severity: "warning" })}><Plus className="mr-1 size-3.5" />Add rule</Button></div>
      {draft && <div className="mb-4 space-y-3 rounded-2xl border border-border p-4">
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="text-sm">Type<select className="mt-1 h-9 w-full rounded-md border border-input bg-background px-2 text-sm" value={draft.kind} onChange={(e) => setDraft({ ...draft, kind: e.target.value })}>{Object.entries(CUSTOM_LABEL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
          <label className="text-sm">Severity<select className="mt-1 h-9 w-full rounded-md border border-input bg-background px-2 text-sm" value={draft.severity} onChange={(e) => setDraft({ ...draft, severity: e.target.value })}><option value="warning">Warning</option><option value="critical">Critical</option></select></label>
        </div>
        {(draft.kind === "banned_phrase" || draft.kind === "required_phrase") && <label className="block text-sm">Phrases (one per line, plain text, up to 50 × 80 characters)<Textarea className="mt-1" rows={3} value={draft.phrases} onChange={(e) => setDraft({ ...draft, phrases: e.target.value })} /></label>}
        {draft.kind === "required_phrase" && <label className="block text-sm">Required in<select className="mt-1 h-9 w-full rounded-md border border-input bg-background px-2 text-sm" value={draft.scope} onChange={(e) => setDraft({ ...draft, scope: e.target.value })}>{Object.entries(SCOPE_LABEL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>}
        {draft.kind === "max_words" && <label className="block text-sm">Maximum words<Input className="mt-1" type="number" min={20} max={2000} value={draft.max} onChange={(e) => setDraft({ ...draft, max: e.target.value })} /></label>}
        <div className="flex gap-2"><Button size="sm" onClick={submit} disabled={custom.isPending}>Save rule</Button><Button size="sm" variant="ghost" onClick={() => setDraft(null)}>Cancel</Button></div>
      </div>}
      {data.custom.length === 0 ? <p className="text-sm text-muted-foreground">No custom rules yet.</p> : <ul className="divide-y divide-border">{data.custom.map((r) => {
        const cfg = (r.config ?? {}) as { phrases?: string[]; scope?: string; max?: number };
        return <li key={r.id} id={`rule-custom:${r.id}`} className={cn("flex flex-wrap items-center gap-3 py-3", focus === `custom:${r.id}` && "rounded-xl bg-accent px-2")}>
          <div className="min-w-0 flex-1"><div className="flex items-center gap-2"><p className="text-sm font-medium">{CUSTOM_LABEL[r.kind]}</p><Sev s={r.severity as "warning"} /></div><p className="truncate text-xs text-muted-foreground">{cfg.phrases?.join(" · ") ?? (cfg.max ? `${cfg.max} words` : "")}{cfg.scope ? ` · ${SCOPE_LABEL[cfg.scope]}` : ""}</p></div>
          <Switch checked={r.enabled} onCheckedChange={(c) => custom.mutate({ id: r.id, kind: r.kind, config: r.config, severity: r.severity, enabled: c })} aria-label="Rule on" />
          <Button size="icon" variant="ghost" aria-label="Delete rule" onClick={() => remove.mutate(r.id)}><Trash2 className="size-4" /></Button>
        </li>;
      })}</ul>}
    </section>
  </div>;
}

export type ProofRow = { id: string; kind: string; title: string; detail: string | null; metric: string | null; source_url: string | null; file_path: string | null };
export const PROOF_LABEL: Record<ProofKind, string> = { client: "Client", result: "Result", case_study: "Case study", deliverable: "Deliverable", testimonial: "Testimonial" };

/** Add-proof form. Files upload straight to your private folder; the server validates type, size and owner. */
export function ProofForm({ kinds, onSaved, onCancel }: { kinds?: ProofKind[]; onSaved: (id: string) => void; onCancel?: () => void }) {
  const save = useServerFn(saveProof);
  const [f, setF] = useState({ kind: (kinds?.[0] ?? "client") as ProofKind, title: "", detail: "", metric: "", source_url: "" });
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const submit = async () => {
    setBusy(true);
    try {
      let file_path: string | null = null;
      if (file) {
        if (!PROOF_FILE_TYPES.includes(file.type) || file.size > PROOF_MAX_BYTES) throw new Error("Files must be PNG, JPEG, WebP or PDF, up to 10 MB.");
        const { data: u } = await supabase.auth.getUser();
        const name = `${crypto.randomUUID()}.${file.name.split(".").pop()?.toLowerCase().replace(/[^a-z0-9]/g, "") || "bin"}`;
        file_path = `${u.user?.id}/${name}`;
        const { error } = await supabase.storage.from("proof").upload(file_path, file, { contentType: file.type, upsert: false });
        if (error) throw new Error("Upload failed.");
      }
      const r = await save({ data: { ...f, detail: f.detail || null, metric: f.metric || null, source_url: f.source_url || null, file_path } });
      toast.success("Proof saved"); onSaved(r.id);
    } catch (e) { err(e); } finally { setBusy(false); }
  };
  return <div className="space-y-3">
    <div className="grid gap-3 sm:grid-cols-2">
      <label className="text-sm">Type<select className="mt-1 h-9 w-full rounded-md border border-input bg-background px-2 text-sm" value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value as ProofKind })}>{(kinds ?? PROOF_KINDS).map((k) => <option key={k} value={k}>{PROOF_LABEL[k]}</option>)}</select></label>
      <label className="text-sm">Title<Input className="mt-1" value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} placeholder={f.kind === "client" ? "Client name, e.g. Pistola" : "Short title"} /></label>
    </div>
    <label className="block text-sm">Detail <span className="text-muted-foreground">({f.detail.length}/500)</span><Textarea className="mt-1" rows={2} maxLength={500} value={f.detail} onChange={(e) => setF({ ...f, detail: e.target.value })} /></label>
    <div className="grid gap-3 sm:grid-cols-2">
      <label className="text-sm">Metric (optional)<Input className="mt-1" value={f.metric} onChange={(e) => setF({ ...f, metric: e.target.value })} placeholder="e.g. 40% more bookings" /></label>
      <label className="text-sm">Source link<Input className="mt-1" value={f.source_url} onChange={(e) => setF({ ...f, source_url: e.target.value })} placeholder="https://" /></label>
    </div>
    <label className="flex items-center gap-2 text-sm text-muted-foreground"><FileUp className="size-4" /><input type="file" accept={PROOF_FILE_TYPES.join(",")} onChange={(e) => setFile(e.target.files?.[0] ?? null)} aria-label="Proof file" className="text-sm" /></label>
    {f.kind === "testimonial" && !f.source_url && !file && <p className="text-xs text-warning">Testimonials count as proof only with a source link or file.</p>}
    <div className="flex gap-2"><Button size="sm" onClick={submit} disabled={busy || f.title.trim().length < 2}>Save proof</Button>{onCancel && <Button size="sm" variant="ghost" onClick={onCancel}>Cancel</Button>}</div>
  </div>;
}

export function ProofPanel() {
  const qc = useQueryClient();
  const list = useServerFn(listProof), del = useServerFn(deleteProof), url = useServerFn(proofFileUrl);
  const { data, isPending } = useQuery({ queryKey: ["proof"], queryFn: () => list() });
  const [adding, setAdding] = useState(false);
  const remove = useMutation({ mutationFn: (id: string) => del({ data: { id } }), onSuccess: () => qc.invalidateQueries({ queryKey: ["proof"] }), onError: err });
  const open = async (id: string) => { try { const r = await url({ data: { id } }); window.open(r.url, "_blank", "noopener,noreferrer"); } catch (e) { err(e); } };
  return <section className="surface p-4 sm:p-5">
    <CopyFromPersonal what="proof" invalidate={[["proof"]]} />
    <div className="mb-3 flex flex-wrap items-center justify-between gap-2"><div><h2 className="font-semibold">Proof library</h2><p className="text-sm text-muted-foreground">Clients, results and deliverables your drafts may mention. Files stay private to you.</p></div><Button size="sm" variant="outline" onClick={() => setAdding(true)}><Plus className="mr-1 size-3.5" />Add proof</Button></div>
    {adding && <div className="mb-4 rounded-2xl border border-border p-4"><ProofForm onSaved={() => { setAdding(false); qc.invalidateQueries({ queryKey: ["proof"] }); }} onCancel={() => setAdding(false)} /></div>}
    {isPending ? <Skeleton className="h-32 w-full rounded-2xl" /> : !data?.length ? <p className="py-6 text-center text-sm text-muted-foreground">No proof yet. Add a client, result or deliverable so Rover can cite it.</p>
      : <ul className="divide-y divide-border">{data.map((p) => <li key={p.id} className="flex flex-wrap items-start gap-3 py-3">
        <div className="min-w-0 flex-1"><div className="flex flex-wrap items-center gap-2"><span className="shell-label text-muted-foreground">{PROOF_LABEL[p.kind as ProofKind]}</span><p className="text-sm font-medium">{p.title}</p>{p.metric && <span className="font-mono text-xs text-primary">{p.metric}</span>}</div>
          {p.detail && <p className="mt-0.5 text-xs text-muted-foreground">{p.detail}</p>}
          <div className="mt-1 flex flex-wrap gap-3 text-xs">{p.source_url && <a href={p.source_url} target="_blank" rel="noreferrer noopener" className="inline-flex items-center gap-1 underline"><ExternalLink className="size-3" />Source</a>}{p.file_path && <button className="inline-flex items-center gap-1 underline" onClick={() => open(p.id)}><Paperclip className="size-3" />File</button>}{p.kind === "testimonial" && !p.source_url && !p.file_path && <span className="text-warning">Not counted: add a source</span>}</div></div>
        <Button size="icon" variant="ghost" aria-label={`Delete ${p.title}`} onClick={() => remove.mutate(p.id)}><Trash2 className="size-4" /></Button>
      </li>)}</ul>}
  </section>;
}
