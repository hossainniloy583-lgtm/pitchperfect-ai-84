import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Progress } from "@/components/ui/progress";
import { listOffers, saveOffer, setOfferStatus } from "@/lib/offers.functions";
import { completion, OFFER_TEMPLATES, TEXT_FIELDS, WIZARD_STEPS, type OfferFields, type CitableResult } from "@/lib/offers";
import { cn } from "@/lib/utils";
import { CopyFromPersonal } from "@/components/copy-from-personal";

type Draft = { lineage_id?: string; title: string; template_id: string | null; fields: OfferFields; status?: string };

export function OffersPanel() {
  const qc = useQueryClient();
  const { data, isLoading } = useQuery({ queryKey: ["offers"], queryFn: () => listOffers() });
  const [scope, setScope] = useState<string | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [step, setStep] = useState(0);
  const [busy, setBusy] = useState(false);

  const workspaces = data?.workspaces ?? [];
  const offers = (data?.offers ?? []).filter((o) => o.workspace_id === scope);
  const companyCount = (data?.offers ?? []).filter((o) => o.workspace_id === null && o.status === "confirmed").length;

  async function refresh() { await qc.invalidateQueries({ queryKey: ["offers"] }); }

  async function save(confirm: boolean) {
    if (!draft || !draft.title.trim()) { toast.error("Give the offer a title."); return; }
    setBusy(true);
    try {
      await saveOffer({ data: { lineage_id: draft.lineage_id, title: draft.title, workspace_id: scope, template_id: draft.template_id, fields: draft.fields as Record<string, unknown>, confirm } });
      await refresh();
      toast.success(confirm ? "Offer confirmed — Rover can now recommend it" : "Saved as draft");
      setDraft(null);
    } catch (e) { toast.error((e as Error).message || "Could not save"); }
    finally { setBusy(false); }
  }

  async function status(lineage_id: string, s: "confirmed" | "draft" | "archived") {
    try { await setOfferStatus({ data: { lineage_id, status: s } }); await refresh(); } catch { toast.error("Could not update"); }
  }

  const set = (k: keyof OfferFields, v: string) => setDraft((d) => d && { ...d, fields: { ...d.fields, [k]: v } });
  const results = draft?.fields.results ?? [];
  const setResults = (r: CitableResult[]) => setDraft((d) => d && { ...d, fields: { ...d.fields, results: r } });

  return (
    <div className="max-w-3xl space-y-5">
      <CopyFromPersonal what="offers" invalidate={[["offers"]]} />
      <p className="text-sm text-muted-foreground">Rover recommends <strong>only confirmed offers</strong>. Company offers apply to every prospect; client offers apply only to that client's prospects and are never shown for another client.</p>

      <div className="flex flex-wrap gap-2" role="tablist" aria-label="Catalogue">
        {[{ id: null as string | null, name: "Company (all prospects)" }, ...workspaces.map((w) => ({ id: w.id as string | null, name: w.name }))].map((w) => (
          <button key={w.id ?? "company"} type="button" role="tab" aria-selected={scope === w.id} onClick={() => { setScope(w.id); setDraft(null); }}
            className={cn("rounded-full border px-3.5 py-1.5 text-sm font-medium", scope === w.id ? "border-primary bg-primary text-primary-foreground" : "border-border bg-card hover:bg-secondary")}>{w.name}</button>
        ))}
      </div>
      {scope && <p className="text-xs text-muted-foreground">This client also inherits {companyCount} confirmed company offer{companyCount === 1 ? "" : "s"}.</p>}

      {!draft && (
        <>
          {isLoading ? <p className="text-sm text-muted-foreground">Loading offers…</p> : offers.length === 0 ? (
            <div className="surface p-5 text-sm text-muted-foreground">No offers here yet. Start from a template or a blank card — or skip for now; Rover will simply not recommend services until you confirm one.</div>
          ) : (
            <div className="space-y-3">
              {offers.map((o) => {
                const pct = completion(o.title, o.fields as OfferFields);
                return (
                  <div key={o.id} className="surface p-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <h3 className="font-semibold">{o.title}</h3>
                        <p className="text-xs text-muted-foreground">{o.status === "confirmed" ? "Confirmed" : "Draft — not used by Rover"} · version {o.version}</p>
                      </div>
                      <div className="flex gap-2">
                        <Button size="sm" variant="outline" onClick={() => { setDraft({ lineage_id: o.lineage_id, title: o.title, template_id: o.template_id, fields: o.fields as OfferFields, status: o.status }); setStep(0); }}>Edit</Button>
                        {o.status === "draft" ? <Button size="sm" onClick={() => status(o.lineage_id, "confirmed")}>Confirm</Button> : <Button size="sm" variant="ghost" onClick={() => status(o.lineage_id, "draft")}>Unconfirm</Button>}
                        <Button size="sm" variant="ghost" onClick={() => status(o.lineage_id, "archived")}>Archive</Button>
                      </div>
                    </div>
                    <div className="mt-3 flex items-center gap-3"><Progress value={pct} className="h-1.5" /><span className="text-xs tabular-nums text-muted-foreground">{pct}% complete</span></div>
                  </div>
                );
              })}
            </div>
          )}
          <section>
            <h2 className="mb-2 text-sm font-semibold">Add an offer</h2>
            <div className="flex flex-wrap gap-2">
              <Button size="sm" variant="outline" onClick={() => { setDraft({ title: "", template_id: null, fields: {} }); setStep(0); }}>Blank card</Button>
              {OFFER_TEMPLATES.map((t) => (
                <Button key={t.id} size="sm" variant="outline" onClick={() => { setDraft({ title: t.title, template_id: t.id, fields: { ...t.fields } }); setStep(0); }}>{t.group}: {t.title}</Button>
              ))}
            </div>
            <p className="mt-2 text-xs text-muted-foreground">Templates are starting points only. They stay drafts until you confirm you actually offer the service.</p>
          </section>
        </>
      )}

      {draft && (
        <div className="surface space-y-4 p-5">
          <ol className="flex flex-wrap gap-2 text-xs">
            {WIZARD_STEPS.map((s, i) => (
              <li key={s}><button type="button" onClick={() => setStep(i)} className={cn("rounded-full px-3 py-1", i === step ? "bg-primary text-primary-foreground" : "bg-secondary")}>{i + 1}. {s}</button></li>
            ))}
          </ol>
          {step === 0 && (
            <div><Label htmlFor="offer-title">Service title</Label><Input id="offer-title" className="mt-1" value={draft.title} onChange={(e) => setDraft({ ...draft, title: e.target.value })} /></div>
          )}
          <div className="grid gap-4 sm:grid-cols-2">
            {TEXT_FIELDS.filter((f) => f.step === step).map((f) => (
              <div key={f.key}><Label htmlFor={`offer-${f.key}`}>{f.label}</Label><Textarea id={`offer-${f.key}`} className="mt-1 min-h-16" placeholder={f.hint} value={draft.fields[f.key] ?? ""} onChange={(e) => set(f.key, e.target.value)} /></div>
            ))}
          </div>
          {step === 2 && (
            <div className="space-y-2">
              <Label>Results Rover may cite</Label>
              {results.map((r, i) => (
                <div key={i} className="grid gap-2 sm:grid-cols-[1fr_1fr_auto]">
                  <Input aria-label="Result" placeholder="e.g. 32% more bookings for a dental clinic" value={r.text} onChange={(e) => setResults(results.map((x, n) => n === i ? { ...x, text: e.target.value } : x))} />
                  <Input aria-label="Proof link" placeholder="https:// proof (optional)" value={r.proof_url ?? ""} onChange={(e) => setResults(results.map((x, n) => n === i ? { ...x, proof_url: e.target.value } : x))} />
                  <Button size="sm" variant="ghost" onClick={() => setResults(results.filter((_, n) => n !== i))}>Remove</Button>
                </div>
              ))}
              <Button size="sm" variant="outline" onClick={() => setResults([...results, { text: "" }])}>Add result</Button>
            </div>
          )}
          <div className="flex items-center gap-3"><Progress value={completion(draft.title, draft.fields)} className="h-1.5" /><span className="text-xs tabular-nums text-muted-foreground">{completion(draft.title, draft.fields)}%</span></div>
          <div className="flex flex-wrap gap-2">
            {step > 0 && <Button variant="ghost" onClick={() => setStep(step - 1)}>Back</Button>}
            {step < WIZARD_STEPS.length - 1 && <Button variant="outline" onClick={() => setStep(step + 1)}>Next</Button>}
            <Button variant="outline" disabled={busy} onClick={() => save(false)}>{draft.status === "confirmed" ? "Save new version" : "Save draft"}</Button>
            {draft.status !== "confirmed" && <Button disabled={busy} onClick={() => save(true)}>Save & confirm I offer this</Button>}
            <Button variant="ghost" onClick={() => setDraft(null)}>Cancel</Button>
          </div>
        </div>
      )}
    </div>
  );
}
