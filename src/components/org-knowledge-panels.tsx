import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Download, Loader2, Share2, Upload, Users } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { Switch } from "@/components/ui/switch";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Progress } from "@/components/ui/progress";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { supabase } from "@/integrations/supabase/client";
import { listImportableDocs } from "@/lib/knowledge.functions";
import {
  addOrgDocFn, addOrgTextFn, addOrgWebsiteFn, archiveOrgFactFn, askOrgKnowledge, createOrgFactFn, editOrgFactFn, finishOrgUploadFn, getOrgKnowledge,
  getOrgSourceFileUrl, listMyKnowledgeOrgs, publishToOrg, removeOrgSourceFn, reviewOrgSourceFn, reviewOrgSuggestionFn, setUseOrgKnowledge,
  startOrgUploadFn, suggestOrgFactFn,
} from "@/lib/org-knowledge.functions";
import { ACCEPT_ATTR, KNOWLEDGE_LIMITS, KNOWLEDGE_SECTIONS, SECTION_LABEL, checkUploadMeta, type KnowledgeSection } from "@/lib/knowledge";
import { cn } from "@/lib/utils";

type OrgData = Awaited<ReturnType<typeof getOrgKnowledge>>;
type OrgFact = OrgData["facts"][number];
type OrgSource = OrgData["sources"][number];
const errMsg = (e: unknown) => (e instanceof Error ? e.message : "Something went wrong.");
const orgKey = (orgId: string, spaceId: string | null) => ["org-knowledge", orgId, spaceId ?? "all"] as const;
export const KNOWLEDGE_ORGS_KEY = ["knowledge-orgs"] as const;

export function useKnowledgeOrgs() {
  return useQuery({ queryKey: KNOWLEDGE_ORGS_KEY, queryFn: () => listMyKnowledgeOrgs(), staleTime: 60_000 });
}

// ------------------------------------------------------------------ personal side: publish + opt-in

/** "Share with team" on a personal fact or source. Only shown to owners/admins of at least one workspace. */
export function PublishButton({ kind, id }: { kind: "fact" | "source"; id: string }) {
  const orgs = useKnowledgeOrgs();
  const manageable = orgs.data?.orgs.filter((o) => o.canManage) ?? [];
  const [open, setOpen] = useState(false);
  const [orgId, setOrgId] = useState<string>("");
  const [space, setSpace] = useState("org");
  const target = orgId || manageable[0]?.id || "";
  const spaces = useQuery({ queryKey: orgKey(target, null), queryFn: () => getOrgKnowledge({ data: { orgId: target } }), enabled: open && Boolean(target) });
  const qc = useQueryClient();
  const publish = useMutation({
    mutationFn: () => publishToOrg({ data: { kind, id, orgId: target, spaceId: space === "org" ? null : space } }),
    onSuccess: (r) => { toast.success(r.already ? "Already shared with this team" : "Shared as a team copy"); setOpen(false); void qc.invalidateQueries({ queryKey: ["org-knowledge"] }); },
    onError: (e) => toast.error(errMsg(e)),
  });
  if (!manageable.length) return null;
  return (
    <>
      <Button size="sm" variant="ghost" onClick={() => setOpen(true)}><Share2 className="mr-1 h-3.5 w-3.5" aria-hidden />Share with team</Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Share with your team</DialogTitle>
            <DialogDescription>This makes a separate team copy. Later changes to your own version won't change it.</DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            {manageable.length > 1 && (
              <div className="space-y-1">
                <Label htmlFor="publish-org">Workspace</Label>
                <Select value={target} onValueChange={(v) => { setOrgId(v); setSpace("org"); }}>
                  <SelectTrigger id="publish-org"><SelectValue /></SelectTrigger>
                  <SelectContent>{manageable.map((o) => <SelectItem key={o.id} value={o.id}>{o.name}</SelectItem>)}</SelectContent>
                </Select>
              </div>
            )}
            <div className="space-y-1">
              <Label htmlFor="publish-space">Who can use it</Label>
              <Select value={space} onValueChange={setSpace}>
                <SelectTrigger id="publish-space"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="org">Everyone in the workspace (not guests)</SelectItem>
                  {spaces.data?.spaces.map((s) => <SelectItem key={s.id} value={s.id}>Only the {s.name} space</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div className="flex justify-end gap-2">
              <Button variant="ghost" onClick={() => setOpen(false)}>Cancel</Button>
              <Button onClick={() => publish.mutate()} disabled={publish.isPending || !target}>{publish.isPending ? "Sharing…" : "Share copy"}</Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}

/** "Also use my team's knowledge" for personal features. Off by default; works only with exactly one workspace. */
export function OrgKnowledgeOptIn() {
  const orgs = useKnowledgeOrgs();
  const qc = useQueryClient();
  const set = useMutation({
    mutationFn: (on: boolean) => setUseOrgKnowledge({ data: { on } }),
    onSuccess: () => qc.invalidateQueries({ queryKey: KNOWLEDGE_ORGS_KEY }),
    onError: (e) => toast.error(errMsg(e)),
  });
  if (!orgs.data?.orgs.length) return null;
  const single = orgs.data.orgs.length === 1;
  const on = orgs.data.useOrg;
  return (
    <div className="surface flex items-start gap-3 p-4" data-testid="org-opt-in">
      <Switch id="use-org-knowledge" checked={on} disabled={set.isPending} onCheckedChange={(v) => set.mutate(v)} />
      <div className="min-w-0">
        <Label htmlFor="use-org-knowledge" className="font-medium">Also use my team's knowledge</Label>
        <p className="mt-0.5 text-xs text-muted-foreground">
          {single
            ? `Analysis, outreach and your agents can also use ${orgs.data.orgs[0]!.name}'s workspace-wide knowledge. Your own facts win when they disagree.`
            : "You're in more than one workspace, so this stays off for personal features until you're in exactly one."}
        </p>
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ team side

const VIEWS = ["facts", "library", "suggestions", "ask"] as const;
type View = (typeof VIEWS)[number];

/** Team knowledge for one workspace. With spaceId, shows workspace-wide items plus that one space. */
export function OrgKnowledge({ orgId, spaceId = null, initialView = "facts" }: { orgId: string; spaceId?: string | null; initialView?: View }) {
  const q = useQuery({ queryKey: orgKey(orgId, spaceId), queryFn: () => getOrgKnowledge({ data: { orgId, spaceId } }) });
  const [view, setView] = useState<View>(initialView);
  if (q.isLoading) return <p className="text-sm text-muted-foreground">Loading team knowledge…</p>;
  if (q.error || !q.data) return <p className="text-sm text-destructive">{q.error ? errMsg(q.error) : "Team knowledge couldn't be loaded."}</p>;
  const d = q.data;
  const pending = d.facts.filter((f) => f.status === "proposed").length + d.sources.filter((x) => x.status === "proposed").length;
  const label: Record<View, string> = { facts: "Facts", library: "Library", suggestions: pending ? `Suggestions (${pending})` : "Suggestions", ask: "Ask" };
  return (
    <div className="space-y-4" data-testid="org-knowledge">
      <p className="text-sm text-muted-foreground">
        {d.canManage ? "Owners and admins manage team knowledge. Members can read it and suggest additions." : "You can read team knowledge and suggest additions. Owners and admins review suggestions."}
        {" "}Workspace Rover and task agents use only this team knowledge.
      </p>
      <div role="tablist" aria-label="Team knowledge sections" className="flex gap-1 overflow-x-auto border-b border-border">
        {VIEWS.map((v) => (
          <button key={v} role="tab" type="button" aria-selected={view === v} onClick={() => setView(v)}
            className={cn("-mb-px shrink-0 border-b-2 px-3 py-2 text-sm", view === v ? "border-primary font-medium text-primary" : "border-transparent text-muted-foreground hover:text-foreground")}>
            {label[v]}
          </button>
        ))}
      </div>
      <div role="tabpanel" aria-label={label[view]}>
        {view === "facts" && <OrgFacts d={d} orgId={orgId} spaceId={spaceId} />}
        {view === "library" && <OrgLibrary d={d} orgId={orgId} spaceId={spaceId} />}
        {view === "suggestions" && <OrgSuggestions d={d} orgId={orgId} spaceId={spaceId} />}
        {view === "ask" && <OrgAsk orgId={orgId} spaceId={spaceId} d={d} />}
      </div>
    </div>
  );
}

function useOrgRefresh() {
  const qc = useQueryClient();
  return () => qc.invalidateQueries({ queryKey: ["org-knowledge"] });
}
const scopeName = (d: OrgData, space: string | null) => (space ? `${d.spaces.find((s) => s.id === space)?.name ?? "Space"} only` : "Workspace-wide");

function SpaceSelect({ d, value, onChange, lockTo }: { d: OrgData; value: string; onChange: (v: string) => void; lockTo: string | null }) {
  return (
    <Select value={value} onValueChange={onChange}>
      <SelectTrigger aria-label="Applies to" className="w-full sm:w-56"><SelectValue /></SelectTrigger>
      <SelectContent>
        <SelectItem value="org">Workspace-wide</SelectItem>
        {d.spaces.filter((s) => !lockTo || s.id === lockTo).map((s) => <SelectItem key={s.id} value={s.id}>{s.name} only</SelectItem>)}
      </SelectContent>
    </Select>
  );
}

function OrgFactDialog({ open, onClose, d, orgId, spaceId, suggest }: { open: boolean; onClose: () => void; d: OrgData; orgId: string; spaceId: string | null; suggest: boolean }) {
  const refresh = useOrgRefresh();
  const [section, setSection] = useState<KnowledgeSection>("faq");
  const [label, setLabel] = useState("");
  const [value, setValue] = useState("");
  const [space, setSpace] = useState(spaceId ?? "org");
  const save = useMutation({
    mutationFn: () => {
      const payload = { orgId, spaceId: space === "org" ? null : space, section, label, value };
      return suggest ? suggestOrgFactFn({ data: payload }) : createOrgFactFn({ data: payload });
    },
    onSuccess: () => { toast.success(suggest ? "Suggestion sent for review" : "Team fact saved"); setLabel(""); setValue(""); onClose(); void refresh(); },
    onError: (e) => toast.error(errMsg(e)),
  });
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>{suggest ? "Suggest a team fact" : "Add a team fact"}</DialogTitle>
          <DialogDescription>{suggest ? "An owner or admin reviews it before Rover can use it." : "Confirmed straight away for everyone who can see this scope."}</DialogDescription>
        </DialogHeader>
        <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); if (label.trim() && value.trim()) save.mutate(); }}>
          <div className="flex flex-col gap-2 sm:flex-row">
            <Select value={section} onValueChange={(v) => setSection(v as KnowledgeSection)}>
              <SelectTrigger aria-label="Section" className="w-full sm:w-56"><SelectValue /></SelectTrigger>
              <SelectContent>{KNOWLEDGE_SECTIONS.map((s) => <SelectItem key={s} value={s}>{SECTION_LABEL[s]}</SelectItem>)}</SelectContent>
            </Select>
            <SpaceSelect d={d} value={space} onChange={setSpace} lockTo={spaceId} />
          </div>
          <Input aria-label="Label" placeholder="e.g. Refund policy" value={label} maxLength={120} onChange={(e) => setLabel(e.target.value)} />
          <Textarea aria-label="Value" placeholder="The fact, in plain words" value={value} maxLength={2000} onChange={(e) => setValue(e.target.value)} />
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" onClick={onClose}>Cancel</Button>
            <Button type="submit" disabled={!label.trim() || !value.trim() || save.isPending}>{save.isPending ? "Saving…" : suggest ? "Send suggestion" : "Save fact"}</Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function OrgFactRow({ f, d, review }: { f: OrgFact; d: OrgData; review?: boolean }) {
  const refresh = useOrgRefresh();
  const [editing, setEditing] = useState(false);
  const [label, setLabel] = useState(f.label);
  const [value, setValue] = useState(f.value);
  const run = async (p: Promise<unknown>, ok: string) => { try { await p; toast.success(ok); setEditing(false); void refresh(); } catch (e) { toast.error(errMsg(e)); } };
  const proposed = f.status === "proposed";
  return (
    <div className="rounded-lg border border-border p-3" data-testid={proposed ? "org-suggestion" : "org-fact"}>
      {editing ? (
        <div className="space-y-2">
          <Input aria-label="Label" value={label} maxLength={120} onChange={(e) => setLabel(e.target.value)} />
          <Textarea aria-label="Value" value={value} maxLength={2000} onChange={(e) => setValue(e.target.value)} />
          <div className="flex gap-2">
            <Button size="sm" onClick={() => run(proposed ? reviewOrgSuggestionFn({ data: { id: f.id, decision: "approve", label, value } }) : editOrgFactFn({ data: { id: f.id, label, value } }), proposed ? "Edited and approved" : "Correction saved")}>{proposed ? "Save & approve" : "Save correction"}</Button>
            <Button size="sm" variant="ghost" onClick={() => setEditing(false)}>Cancel</Button>
          </div>
        </div>
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-medium break-words">{f.label}</span>
            <Badge variant="outline">{scopeName(d, f.space_id)}</Badge>
            {proposed && <Badge variant="secondary">{review ? "Suggested by a teammate" : "Waiting for review"}</Badge>}
            {f.published_from && <Badge variant="secondary">Shared copy</Badge>}
            {f.revision > 1 && <Badge variant="outline">Rev {f.revision}</Badge>}
          </div>
          <p className="mt-1 whitespace-pre-wrap break-words text-sm">{f.value}</p>
          {d.canManage && (
            <div className="mt-2 flex flex-wrap gap-1">
              {proposed ? (
                <>
                  <Button size="sm" onClick={() => run(reviewOrgSuggestionFn({ data: { id: f.id, decision: "approve" } }), "Approved")}>Approve</Button>
                  <Button size="sm" variant="ghost" onClick={() => setEditing(true)}>Edit</Button>
                  <Button size="sm" variant="ghost" onClick={() => run(reviewOrgSuggestionFn({ data: { id: f.id, decision: "reject" } }), "Rejected")}>Reject</Button>
                </>
              ) : (
                <>
                  <Button size="sm" variant="ghost" onClick={() => setEditing(true)}>Correct</Button>
                  <Button size="sm" variant="ghost" onClick={() => run(archiveOrgFactFn({ data: { id: f.id } }), "Archived")}>Archive</Button>
                </>
              )}
            </div>
          )}
        </>
      )}
    </div>
  );
}

function OrgFacts({ d, orgId, spaceId }: { d: OrgData; orgId: string; spaceId: string | null }) {
  const [open, setOpen] = useState(false);
  const facts = d.facts.filter((f) => f.status === "confirmed");
  return (
    <div className="space-y-5">
      <div className="flex justify-end">
        <Button onClick={() => setOpen(true)}>{d.canManage ? "Add a team fact" : "Suggest a fact"}</Button>
      </div>
      {!facts.length && <p className="text-sm text-muted-foreground">No team facts yet.{d.canManage ? " Add one, or share facts from your own knowledge." : ""}</p>}
      {KNOWLEDGE_SECTIONS.map((s) => {
        const items = facts.filter((f) => f.section === s);
        if (!items.length) return null;
        return (
          <section key={s} className="border-b border-border pb-5">
            <h2 className="font-semibold">{SECTION_LABEL[s]} <span className="text-sm font-normal text-muted-foreground">({items.length})</span></h2>
            <div className="mt-3 space-y-3">{items.map((f) => <OrgFactRow key={f.id} f={f} d={d} />)}</div>
          </section>
        );
      })}
      <OrgFactDialog open={open} onClose={() => setOpen(false)} d={d} orgId={orgId} spaceId={spaceId} suggest={!d.canManage} />
    </div>
  );
}

function OrgSuggestions({ d, orgId, spaceId }: { d: OrgData; orgId: string; spaceId: string | null }) {
  const [open, setOpen] = useState(false);
  const proposed = d.facts.filter((f) => f.status === "proposed");
  const sources = d.sources.filter((x) => x.status === "proposed");
  return (
    <div className="space-y-3">
      <div className="flex justify-end"><Button variant="outline" onClick={() => setOpen(true)}>Suggest a fact</Button></div>
      {!proposed.length && !sources.length && <p className="text-sm text-muted-foreground">{d.canManage ? "No suggestions waiting for review." : "You have no suggestions waiting for review."}</p>}
      {sources.length > 0 && (
        <section className="space-y-2" aria-label="Suggested sources">
          <h2 className="text-sm font-semibold">Suggested sources ({sources.length})</h2>
          {sources.map((x) => <SuggestedSourceRow key={x.id} s={x} d={d} />)}
        </section>
      )}
      {proposed.length > 0 && sources.length > 0 && <h2 className="pt-2 text-sm font-semibold">Suggested facts ({proposed.length})</h2>}
      {proposed.map((f) => <OrgFactRow key={f.id} f={f} d={d} review={d.canManage} />)}
      <OrgFactDialog open={open} onClose={() => setOpen(false)} d={d} orgId={orgId} spaceId={spaceId} suggest />
    </div>
  );
}

const KIND_NAME: Record<string, string> = { upload: "File", website: "Website", text: "Pasted text", doc: "Workspace doc" };
const mb = (n: number) => `${(n / 1024 / 1024).toFixed(n < 10 * 1024 * 1024 ? 1 : 0)} MB`;
type AddResult = Awaited<ReturnType<typeof addOrgTextFn>>;
function reportOrgAdd(r: AddResult) {
  if (r.status === "failed") toast.error(r.error);
  else if (r.status === "proposed") toast.success("Suggestion sent. An owner or admin reviews it before it's read.");
  else { toast.success(`Added: ${r.chunks} passage${r.chunks === 1 ? "" : "s"}, ${r.suggestions} suggested fact${r.suggestions === 1 ? "" : "s"}`); if (r.note) toast.message(r.note); }
}

/** Owners/admins add straight into the team Library; managers/members suggest a source for review. */
function OrgAddSource({ d, orgId, spaceId }: { d: OrgData; orgId: string; spaceId: string | null }) {
  const refresh = useOrgRefresh();
  const suggest = !d.canManage;
  const [scope, setScope] = useState(spaceId ?? "org");
  const [busy, setBusy] = useState<string | null>(null);
  const [urls, setUrls] = useState("");
  const [pages, setPages] = useState("2");
  const [paste, setPaste] = useState({ title: "", text: "" });
  const [docId, setDocId] = useState("");
  const docs = useQuery({ queryKey: ["knowledge-docs"], queryFn: () => listImportableDocs() });
  const orgDocs = (docs.data ?? []).filter((x) => x.org_id === orgId);
  const target = scope === "org" ? null : scope;
  const go = async (label: string, fn: () => Promise<AddResult>) => {
    setBusy(label);
    try { reportOrgAdd(await fn()); return true; } catch (e) { toast.error(errMsg(e)); return false; } finally { setBusy(null); void refresh(); }
  };
  const uploadFiles = async (files: FileList | null) => {
    if (!files?.length) return;
    for (const file of [...files].slice(0, 10)) {
      const meta = checkUploadMeta(file.name, file.size);
      if (!meta.ok) { toast.error(`${file.name}: ${meta.reason}`); continue; }
      await go(`upload:${file.name}`, async () => {
        const t = await startOrgUploadFn({ data: { orgId, spaceId: target, name: file.name, size: file.size } });
        const up = await supabase.storage.from("knowledge-files").uploadToSignedUrl(t.path, t.token, file, { contentType: file.type || "application/octet-stream" });
        if (up.error) throw new Error("The upload failed. Try again.");
        return finishOrgUploadFn({ data: { id: t.id } });
      });
    }
  };
  const verb = suggest ? "Suggest" : "Add";
  return (
    <section className="surface space-y-4 p-5" data-testid="org-add-source">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <h2 className="font-semibold">{suggest ? "Suggest a source" : "Add a team source"}</h2>
          <p className="text-xs text-muted-foreground">{suggest ? "An owner or admin reviews it. Nothing is read or used until it's approved." : "Read straight away and usable by everyone in the scope you pick."}</p>
        </div>
        <SpaceSelect d={d} value={scope} onChange={setScope} lockTo={spaceId} />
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
            <input type="file" multiple accept={ACCEPT_ATTR} className="sr-only" aria-label="Upload team files" disabled={Boolean(busy)} onChange={(e) => { void uploadFiles(e.target.files); e.target.value = ""; }} />
          </label>
        </TabsContent>
        <TabsContent value="website" className="space-y-2">
          <Textarea aria-label="Website pages" placeholder={"https://youragency.com\nhttps://youragency.com/services"} rows={3} value={urls} onChange={(e) => setUrls(e.target.value)} />
          <div className="flex flex-wrap items-center gap-2">
            <Select value={pages} onValueChange={setPages}>
              <SelectTrigger aria-label="Pages to read" className="w-36"><SelectValue /></SelectTrigger>
              <SelectContent>{Array.from({ length: 10 }, (_, i) => String(i + 1)).map((n) => <SelectItem key={n} value={n}>{n} page{n === "1" ? "" : "s"}</SelectItem>)}</SelectContent>
            </Select>
            <Button disabled={!urls.trim() || Boolean(busy)} onClick={() => void go("website", () => addOrgWebsiteFn({ data: { orgId, spaceId: target, urls: urls.split(/\s+/).filter(Boolean).slice(0, 10), pages: Number(pages) } }))}>
              {busy === "website" ? <><Loader2 className="mr-1 h-4 w-4 animate-spin" />{suggest ? "Sending…" : "Reading…"}</> : suggest ? "Suggest website" : "Read pages"}
            </Button>
          </div>
          <p className="text-xs text-muted-foreground">Only pages on the same website as the first address are read, up to 10.</p>
        </TabsContent>
        <TabsContent value="text" className="space-y-2">
          <Input aria-label="Title" placeholder="Title, e.g. Pricing sheet" maxLength={200} value={paste.title} onChange={(e) => setPaste({ ...paste, title: e.target.value })} />
          <Textarea aria-label="Text" rows={6} maxLength={KNOWLEDGE_LIMITS.maxPasteChars} value={paste.text} onChange={(e) => setPaste({ ...paste, text: e.target.value })} />
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs tabular-nums text-muted-foreground">{paste.text.length.toLocaleString()} / 50,000</span>
            <Button disabled={!paste.title.trim() || paste.text.trim().length < 20 || Boolean(busy)} onClick={async () => { if (await go("text", () => addOrgTextFn({ data: { orgId, spaceId: target, ...paste } }))) setPaste({ title: "", text: "" }); }}>
              {busy === "text" ? <><Loader2 className="mr-1 h-4 w-4 animate-spin" />Sending…</> : `${verb} text`}
            </Button>
          </div>
        </TabsContent>
        <TabsContent value="doc" className="space-y-2">
          {orgDocs.length ? (
            <div className="flex flex-col gap-2 sm:flex-row">
              <Select value={docId} onValueChange={setDocId}>
                <SelectTrigger aria-label="Workspace doc" className="sm:flex-1"><SelectValue placeholder="Choose a doc you can read" /></SelectTrigger>
                <SelectContent>{orgDocs.map((x) => <SelectItem key={x.id} value={x.id}>{x.title || "Untitled"}</SelectItem>)}</SelectContent>
              </Select>
              <Button disabled={!docId || Boolean(busy)} onClick={() => void go("doc", () => addOrgDocFn({ data: { orgId, spaceId: target, docId } }))}>{busy === "doc" ? "Sending…" : `${verb} snapshot`}</Button>
            </div>
          ) : <p className="text-sm text-muted-foreground">{docs.isLoading ? "Loading docs…" : "No docs in this workspace you can read yet."}</p>}
          <p className="text-xs text-muted-foreground">A snapshot is stored with a link back to the doc. Later edits to the doc aren't copied.</p>
        </TabsContent>
      </Tabs>
      {busy?.startsWith("upload:") && <p className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" />{suggest ? "Sending" : "Processing"} {busy.slice(7)}…</p>}
    </section>
  );
}

function SuggestedSourceRow({ s, d }: { s: OrgSource; d: OrgData }) {
  const refresh = useOrgRefresh();
  const [busy, setBusy] = useState<"approve" | "reject" | null>(null);
  const decide = async (decision: "approve" | "reject") => {
    setBusy(decision);
    try {
      const r = await reviewOrgSourceFn({ data: { id: s.id, decision } });
      if (r.status === "rejected") toast.success("Suggestion rejected");
      else if (r.status === "failed") toast.error(r.error);
      else if (r.status === "ready") { toast.success(`Approved and added: ${r.chunks} passage${r.chunks === 1 ? "" : "s"}`); if (r.note) toast.message(r.note); }
    } catch (e) { toast.error(errMsg(e)); } finally { setBusy(null); void refresh(); }
  };
  return (
    <div className="rounded-lg border border-border p-3" data-testid="org-source-suggestion">
      <div className="flex flex-wrap items-center gap-2">
        <span className="min-w-0 truncate font-medium" title={s.title}>{s.title}</span>
        <Badge variant="outline">{KIND_NAME[s.kind] ?? s.kind}</Badge>
        <Badge variant="outline">{scopeName(d, s.space_id)}</Badge>
        <Badge variant="secondary">{d.canManage ? (s.mine ? "Your suggestion" : "Suggested by a teammate") : "Waiting for review"}</Badge>
      </div>
      {s.preview && <p className="mt-1 line-clamp-3 whitespace-pre-wrap break-words text-xs text-muted-foreground">{s.preview}</p>}
      <div className="mt-2 flex flex-wrap gap-1">
        {s.has_file && <OpenFileButton id={s.id} />}
        {d.canManage && (
          <>
            <Button size="sm" disabled={Boolean(busy)} onClick={() => void decide("approve")}>{busy === "approve" ? <><Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" />Reading…</> : "Approve & add"}</Button>
            <Button size="sm" variant="ghost" disabled={Boolean(busy)} onClick={() => void decide("reject")}>Reject</Button>
          </>
        )}
      </div>
    </div>
  );
}

function OpenFileButton({ id }: { id: string }) {
  const open = async () => {
    try { const { url } = await getOrgSourceFileUrl({ data: { id } }); window.open(url, "_blank", "noopener,noreferrer"); }
    catch (e) { toast.error(errMsg(e)); }
  };
  return <Button size="sm" variant="ghost" onClick={() => void open()}><Download className="mr-1 h-3.5 w-3.5" aria-hidden />Open</Button>;
}

function OrgLibrary({ d, orgId, spaceId }: { d: OrgData; orgId: string; spaceId: string | null }) {
  const refresh = useOrgRefresh();
  const remove = async (id: string) => {
    if (!window.confirm("Remove this source from team knowledge? Its passages stop being used.")) return;
    try { await removeOrgSourceFn({ data: { id } }); toast.success("Removed"); void refresh(); } catch (e) { toast.error(errMsg(e)); }
  };
  const list = d.sources.filter((s) => s.status !== "proposed");
  const waiting = d.sources.length - list.length;
  const u = d.usage;
  return (
    <div className="space-y-4">
      {u && (
        <section className="surface grid gap-4 p-5 sm:grid-cols-2" aria-label="Team library usage">
          <div><p className="text-sm text-muted-foreground">Team sources</p><p className="font-medium tabular-nums">{u.sources} / {u.maxSources}</p><Progress value={(u.sources / u.maxSources) * 100} className="mt-1 h-1.5" aria-label="Team sources used" /></div>
          <div><p className="text-sm text-muted-foreground">Team storage</p><p className="font-medium tabular-nums">{mb(u.bytes)} / {mb(u.maxBytes)}</p><Progress value={(u.bytes / u.maxBytes) * 100} className="mt-1 h-1.5" aria-label="Team storage used" /></div>
          <p className="text-xs text-muted-foreground sm:col-span-2">Counted for the whole workspace, including suggestions waiting for review. You can also share sources from your own library.</p>
        </section>
      )}
      <OrgAddSource d={d} orgId={orgId} spaceId={spaceId} />
      {waiting > 0 && <p className="text-sm text-muted-foreground">{waiting} suggested source{waiting === 1 ? "" : "s"} waiting in Suggestions.</p>}
      {!list.length && <p className="text-sm text-muted-foreground">No team sources yet.</p>}
      <ul className="space-y-2">
        {list.map((s) => (
          <li key={s.id} className="flex flex-col gap-2 rounded-lg border border-border p-3 sm:flex-row sm:items-center" data-testid="org-source">
            <div className="min-w-0 flex-1">
              <p className="truncate font-medium" title={s.title}>{s.title}</p>
              <p className="text-xs text-muted-foreground">{KIND_NAME[s.kind] ?? s.kind} · {scopeName(d, s.space_id)} · {s.chunk_count} passage{s.chunk_count === 1 ? "" : "s"}{s.status !== "ready" ? ` · ${s.status}` : ""}</p>
              {s.status === "failed" && s.error && <p className="text-xs text-destructive">{s.error}</p>}
            </div>
            <div className="flex gap-1">
              {s.has_file && <OpenFileButton id={s.id} />}
              {d.canManage && <Button size="sm" variant="ghost" onClick={() => void remove(s.id)}>Remove</Button>}
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}

type AskOk = Extract<Awaited<ReturnType<typeof askOrgKnowledge>>, { ok: true }>;
function OrgAsk({ orgId, spaceId, d }: { orgId: string; spaceId: string | null; d: OrgData }) {
  const [question, setQuestion] = useState("");
  const [space, setSpace] = useState(spaceId ?? "org");
  const [result, setResult] = useState<{ q: string; r: AskOk } | null>(null);
  const ask = useMutation({
    mutationFn: () => askOrgKnowledge({ data: { orgId, spaceId: space === "org" ? null : space, question } }),
    onSuccess: (r) => { if (r.ok) setResult({ q: question, r }); else toast.error(r.reason); },
    onError: (e) => toast.error(errMsg(e)),
  });
  return (
    <div className="space-y-4">
      <section className="surface space-y-3 p-5">
        <h2 className="flex items-center gap-2 font-semibold"><Users className="h-4 w-4" aria-hidden />Ask team knowledge</h2>
        <p className="text-sm text-muted-foreground">Answers use only confirmed team facts and team library passages for the scope you pick — never anyone's personal knowledge.</p>
        <form className="flex flex-col gap-2 sm:flex-row" onSubmit={(e) => { e.preventDefault(); if (question.trim().length >= 3) ask.mutate(); }}>
          <Input aria-label="Question" placeholder="e.g. What's our refund policy?" maxLength={KNOWLEDGE_LIMITS.maxQuestion} value={question} onChange={(e) => setQuestion(e.target.value)} className="flex-1" />
          <SpaceSelect d={d} value={space} onChange={setSpace} lockTo={spaceId} />
          <Button type="submit" disabled={question.trim().length < 3 || ask.isPending}>{ask.isPending ? <><Loader2 className="mr-1 h-4 w-4 animate-spin" />Asking…</> : "Ask"}</Button>
        </form>
      </section>
      {result && (
        <section className="surface space-y-3 p-5" aria-live="polite" data-testid="org-answer">
          <p className="text-xs text-muted-foreground">Q: {result.q}</p>
          <p className={cn("whitespace-pre-wrap text-sm", !result.r.covered && "font-medium")}>{result.r.answer}</p>
          {result.r.citations.length > 0 && (
            <ol className="space-y-2">
              {result.r.citations.map((c) => (
                <li key={c.n} className="rounded-lg border border-border p-3 text-sm">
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
