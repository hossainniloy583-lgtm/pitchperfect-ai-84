import { createFileRoute, Link } from "@tanstack/react-router";
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { format } from "date-fns";
import { AppShell } from "@/components/app-shell";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { confirmFact, correctFact, forgetFact, listBrain, proposeFromWebsite, saveFact } from "@/lib/brain.functions";

export const Route = createFileRoute("/_authenticated/knowledge")({
  head: () => ({
    meta: [
      { title: "Knowledge — Rover" },
      { name: "description", content: "Your Business Brain: approved facts Rover's agents use for every mission." },
      { name: "robots", content: "noindex" },
      { property: "og:title", content: "Knowledge — Rover" },
      { property: "og:description", content: "Approved business facts with sources and revisions." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: KnowledgePage,
});

const SECTION_LABEL: Record<string, string> = {
  identity: "Company identity", goals: "Goals & time zone", services: "Services, offers & prices", ideal_client: "Ideal client",
  disqualifiers: "Disqualifiers", do_not_contact: "Do-not-contact & existing customers", proof: "Proof & case studies",
  tone: "Tone & claims", sales_process: "Sales process & questions", approvals: "Approval preferences",
};
type Section = keyof typeof SECTION_LABEL;
type Fact = Awaited<ReturnType<typeof listBrain>>["facts"][number];

function KnowledgePage() {
  const qc = useQueryClient();
  const { data, isLoading } = useQuery({ queryKey: ["brain"], queryFn: () => listBrain() });
  const refresh = () => qc.invalidateQueries({ queryKey: ["brain"] });
  const [draft, setDraft] = useState({ section: "services" as Section, label: "", value: "", workspace_id: "company" });
  const [url, setUrl] = useState("");

  const add = useMutation({
    mutationFn: () => saveFact({ data: { section: draft.section as never, label: draft.label, value: draft.value, workspace_id: draft.workspace_id === "company" ? null : draft.workspace_id } }),
    onSuccess: () => { setDraft((d) => ({ ...d, label: "", value: "" })); refresh(); toast.success("Fact saved"); },
    onError: (e: Error) => toast.error(e.message),
  });
  const propose = useMutation({
    mutationFn: () => proposeFromWebsite({ data: { url } }),
    onSuccess: (r) => { if (r.ok) { toast.success(`${r.count} suggestions to review`); refresh(); } else toast.error(r.reason); },
    onError: () => toast.error("Couldn't review that website."),
  });

  const facts = data?.facts ?? [];
  const proposed = facts.filter((f) => f.status === "proposed");
  const confirmed = facts.filter((f) => f.status === "confirmed");
  const wsName = (id: string | null) => (id ? data?.workspaces.find((w) => w.id === id)?.name ?? "Client" : "Company-wide");

  return (
    <AppShell title="Knowledge" subtitle="Your Business Brain — only confirmed facts are used by agents" actions={<Link to="/verifier" search={{ tab: "proof" }} className="rounded-md border border-border px-3 py-1.5 text-sm hover:border-primary/40">Proof library</Link>}>
      <div className="grid gap-6 lg:grid-cols-[1fr_340px]">
        <div className="space-y-6">
          {proposed.length > 0 && (
            <section className="surface p-5">
              <h2 className="font-semibold">Suggestions to review ({proposed.length})</h2>
              <p className="mt-1 text-sm text-muted-foreground">Taken from your website. Agents won't use them until you confirm.</p>
              <div className="mt-4 space-y-3">{proposed.map((f) => <FactRow key={f.id} fact={f} scope={wsName(f.workspace_id)} onChanged={refresh} />)}</div>
            </section>
          )}
          {isLoading ? <p className="text-sm text-muted-foreground">Loading…</p> : Object.keys(SECTION_LABEL).map((s) => {
            const items = confirmed.filter((f) => f.section === s);
            return (
              <section key={s} className="border-b border-border pb-5">
                <h2 className="font-semibold">{SECTION_LABEL[s]}</h2>
                {items.length ? <div className="mt-3 space-y-3">{items.map((f) => <FactRow key={f.id} fact={f} scope={wsName(f.workspace_id)} onChanged={refresh} />)}</div>
                  : <p className="mt-2 text-sm text-muted-foreground">Nothing confirmed yet.</p>}
              </section>
            );
          })}
          {data?.legacy.services.length ? (
            <section className="surface p-5 text-sm">
              <h2 className="font-semibold">From your existing settings</h2>
              <p className="mt-1 text-muted-foreground">These are still used. Add them here as facts to track source and revisions.</p>
              <ul className="mt-3 list-disc pl-5">{data.legacy.services.map((s) => <li key={s.service_name}>{s.service_name}{s.typical_pricing ? ` — ${s.typical_pricing}` : ""}</li>)}</ul>
            </section>
          ) : null}
        </div>
        <aside className="space-y-5">
          <div className="surface space-y-3 p-5">
            <h2 className="font-semibold">Add a fact</h2>
            <Select value={draft.section} onValueChange={(v) => setDraft({ ...draft, section: v as Section })}>
              <SelectTrigger aria-label="Section"><SelectValue /></SelectTrigger>
              <SelectContent>{Object.entries(SECTION_LABEL).map(([k, v]) => <SelectItem key={k} value={k}>{v}</SelectItem>)}</SelectContent>
            </Select>
            <Select value={draft.workspace_id} onValueChange={(v) => setDraft({ ...draft, workspace_id: v })}>
              <SelectTrigger aria-label="Applies to"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="company">Company-wide</SelectItem>
                {data?.workspaces.map((w) => <SelectItem key={w.id} value={w.id}>Only client: {w.name}</SelectItem>)}
              </SelectContent>
            </Select>
            <Input placeholder="Label, e.g. SEO retainer price" value={draft.label} onChange={(e) => setDraft({ ...draft, label: e.target.value })} />
            <Textarea placeholder="Fact, e.g. £1,200–£2,500 per month" value={draft.value} onChange={(e) => setDraft({ ...draft, value: e.target.value })} />
            <Button className="w-full" disabled={!draft.label || !draft.value || add.isPending} onClick={() => add.mutate()}>Save fact</Button>
          </div>
          <div className="surface space-y-3 p-5">
            <h2 className="font-semibold">Suggest from my website</h2>
            <p className="text-sm text-muted-foreground">Rover reads the page and proposes facts for you to confirm. Nothing about budget, results or pricing is guessed.</p>
            <Input placeholder="https://youragency.com" value={url} onChange={(e) => setUrl(e.target.value)} />
            <Button variant="outline" className="w-full" disabled={url.length < 4 || propose.isPending} onClick={() => propose.mutate()}>{propose.isPending ? "Reading…" : "Review website"}</Button>
          </div>
        </aside>
      </div>
    </AppShell>
  );
}

function FactRow({ fact, scope, onChanged }: { fact: Fact; scope: string; onChanged: () => void }) {
  const [editing, setEditing] = useState(false);
  const [label, setLabel] = useState(fact.label);
  const [value, setValue] = useState(fact.value);
  const run = async (p: Promise<unknown>, ok: string) => { try { await p; toast.success(ok); setEditing(false); onChanged(); } catch (e) { toast.error((e as Error).message); } };
  return (
    <div className="rounded-lg border border-border p-3">
      {editing ? (
        <div className="space-y-2">
          <Input aria-label="Label" value={label} onChange={(e) => setLabel(e.target.value)} />
          <Textarea aria-label="Value" value={value} onChange={(e) => setValue(e.target.value)} />
          <div className="flex gap-2">
            <Button size="sm" onClick={() => run(correctFact({ data: { id: fact.id, label, value } }), "Correction saved")}>Save correction</Button>
            <Button size="sm" variant="ghost" onClick={() => setEditing(false)}>Cancel</Button>
          </div>
        </div>
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-medium">{fact.label}</span>
            <Badge variant="outline">{scope}</Badge>
            <Badge variant="secondary">{fact.source_kind === "website" ? "From website" : "Typed in"}</Badge>
            {fact.revision > 1 && <Badge variant="outline">Rev {fact.revision}</Badge>}
          </div>
          <p className="mt-1 whitespace-pre-wrap text-sm">{fact.value}</p>
          <p className="mt-1 text-xs text-muted-foreground">Checked {format(new Date(fact.checked_at), "d MMM yyyy")}{fact.source_ref ? ` · ${fact.source_ref}` : ""}</p>
          <div className="mt-2 flex gap-1">
            {fact.status === "proposed" && <Button size="sm" onClick={() => run(confirmFact({ data: { id: fact.id } }), "Confirmed")}>Confirm</Button>}
            <Button size="sm" variant="ghost" onClick={() => setEditing(true)}>{fact.status === "proposed" ? "Edit" : "Correct"}</Button>
            <Button size="sm" variant="ghost" onClick={() => run(forgetFact({ data: { id: fact.id } }), "Forgotten")}>Forget</Button>
          </div>
        </>
      )}
    </div>
  );
}
