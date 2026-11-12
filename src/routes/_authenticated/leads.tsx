import { useEffect, useRef, useState } from "react";
import { READINESS, contactChance, effectiveStatus, isGenericInbox } from "@/lib/lead-quality";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import ReactMarkdown from "react-markdown";
import { toast } from "sonner";
import { z } from "zod";
import {
  ArrowUp,
  Loader2,
  Plus,
  Trash2,
  Mail,
  Linkedin,
  Globe,
  Eye,
  Sparkles,
  UserPlus,
  Radar,
  MessageSquare,
  Check,
} from "lucide-react";
import { AppShell } from "@/components/app-shell";
import { KnowledgeReceipt } from "@/components/knowledge-receipt";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Checkbox } from "@/components/ui/checkbox";
import { Badge } from "@/components/ui/badge";
import {
  listLeadChats,
  getLeadChat,
  setEnrichLater,
  deleteLeadChat,
  startLeadSearch,
  runLeadSearch,
  getActiveLeadSearch,
  cancelLeadSearch,
  revealLead,
  leadsToProspects,
  getLeadUsage,
} from "@/lib/leads.functions";
import { analyzeProspect } from "@/lib/analysis.functions";
import { cn } from "@/lib/utils";
import { CLAIM_MS, MAX_ATTEMPTS, STAGE_LABELS, isTerminal } from "@/lib/lead-jobs";

export const Route = createFileRoute("/_authenticated/leads")({
  validateSearch: z.object({ chat: z.string().optional(), q: z.string().optional() }),
  head: () => ({
    meta: [
      { title: "Find Leads — Rover" },
      { name: "description", content: "Chat with Rover's AI to find targeted B2B leads with verified contact details." },
      { property: "og:title", content: "Find Leads — Rover" },
      { property: "og:description", content: "Describe your ideal client and Rover finds matching decision-makers." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: LeadsPage,
});

type Lead = Awaited<ReturnType<typeof getLeadChat>>["leads"][number];

const SUGGESTIONS = [
  "Dental clinic owners in London with 1–50 employees",
  "Marketing managers at e-commerce brands in the US, 11–200 staff",
  "Restaurant owners in Dhaka",
  "Founders of real estate agencies in Dubai",
];

function LeadsPage() {
  const { chat, q } = Route.useSearch();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const [input, setInput] = useState("");
  const [pending, setPending] = useState<string | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState<string | null>(null);
  const bottomRef = useRef<HTMLDivElement>(null);
  const sentQuery = useRef<string | null>(null);

  const chats = useQuery({ queryKey: ["lead-chats"], queryFn: () => listLeadChats() });
  const usage = useQuery({ queryKey: ["lead-usage"], queryFn: () => getLeadUsage() });
  const thread = useQuery({
    queryKey: ["lead-chat", chat],
    queryFn: () => getLeadChat({ data: { id: chat! } }),
    enabled: !!chat,
  });

  useEffect(() => setSelected(new Set()), [chat]);
  // A query handed over from the dashboard chat bar is sent once, then cleared
  // from the URL so refreshing doesn't resend it.
  useEffect(() => {
    if (!q || sentQuery.current === q) return;
    sentQuery.current = q;
    navigate({ to: "/leads", search: { chat }, replace: true }).catch(() => {});
    send(q);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q]);
  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [thread.data?.messages.length, pending]);

  // Durable search job for this chat: polled while active, resumed after refresh.
  const job = useQuery({
    queryKey: ["lead-job", chat],
    queryFn: () => getActiveLeadSearch({ data: { chatId: chat! } }),
    enabled: !!chat,
    refetchInterval: (query) => {
      const j = query.state.data;
      if (!j) return false;
      if (j.status === "queued" || j.status === "running") return 1500;
      if (j.status === "failed" && j.next_attempt_at && j.attempts < MAX_ATTEMPTS) return 2000;
      return false;
    },
  });
  const kicked = useRef<string | null>(null);
  function kick(jobId: string, tag: string) {
    if (kicked.current === tag) return;
    kicked.current = tag;
    runLeadSearch({ data: { jobId } })
      .catch(() => {})
      .finally(() => qc.invalidateQueries({ queryKey: ["lead-job", chat] }));
  }
  // Start queued jobs, resume abandoned ones, and auto-retry transient failures after backoff.
  useEffect(() => {
    const j = job.data;
    if (!j) return;
    const nowIso = new Date().toISOString();
    const updated = new Date(j.updated_at).getTime();
    if (j.status === "queued") kick(j.id, `${j.id}:q:${j.attempts}`);
    else if (j.status === "running" && Date.now() - updated > CLAIM_MS) kick(j.id, `${j.id}:r:${j.attempts}`);
    else if (j.status === "failed" && j.attempts < MAX_ATTEMPTS && j.next_attempt_at && j.next_attempt_at <= nowIso)
      kick(j.id, `${j.id}:f:${j.attempts}`);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [job.data?.id, job.data?.status, job.data?.attempts, job.data?.updated_at, job.dataUpdatedAt]);
  // Show newly saved leads as they arrive, and the final reply when the job ends.
  useEffect(() => {
    if (!job.data) return;
    qc.invalidateQueries({ queryKey: ["lead-chat", chat] });
    if (isTerminal(job.data.status)) qc.invalidateQueries({ queryKey: ["lead-chats"] });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [job.data?.found, job.data?.status]);

  const activeJob = job.data && (job.data.status === "queued" || job.data.status === "running" || (job.data.status === "failed" && !!job.data.next_attempt_at && job.data.attempts < MAX_ATTEMPTS)) ? job.data : null;

  async function send(text?: string) {
    const message = (text ?? input).trim();
    if (!message || pending || activeJob) return;
    setInput("");
    setPending(message);
    try {
      const res = await startLeadSearch({ data: { chatId: chat ?? null, message, idempotencyKey: crypto.randomUUID() } });
      qc.setQueryData(["lead-job", res.chat_id], res);
      if (res.chat_id !== chat) navigate({ to: "/leads", search: { chat: res.chat_id } });
      await Promise.all([
        qc.invalidateQueries({ queryKey: ["lead-chat", res.chat_id] }),
        qc.invalidateQueries({ queryKey: ["lead-chats"] }),
      ]);
    } catch (e) {
      toast.error(e instanceof Error && e.message.includes("quickly") ? e.message : "Couldn't start your search. Please try again.");
      setInput(message);
    } finally {
      setPending(null);
    }
  }

  async function cancel() {
    if (!activeJob) return;
    try {
      await cancelLeadSearch({ data: { jobId: activeJob.id } });
      toast.success("Search stopped");
    } catch {
      toast.error("Couldn't stop the search.");
    }
    qc.invalidateQueries({ queryKey: ["lead-job", chat] });
  }

  async function enrichLater(lead: Lead) {
    try {
      await setEnrichLater({ data: { leadIds: [lead.id], value: !lead.enrich_later } });
      qc.invalidateQueries({ queryKey: ["lead-chat", chat] });
    } catch {
      toast.error("Couldn't update the list.");
    }
  }

  async function reveal(lead: Lead) {
    setBusy(lead.id);
    try {
      const r = await revealLead({ data: { leadId: lead.id } });
      if (!r.ok) {
        toast.error(r.error === "NO_LEAD_CREDITS" ? "You're out of lead credits this month." : r.error);
      } else toast.success("Contact revealed");
      qc.invalidateQueries({ queryKey: ["lead-chat", chat] });
      qc.invalidateQueries({ queryKey: ["prospects"] });
      qc.invalidateQueries({ queryKey: ["lead-usage"] });
    } catch {
      toast.error("Reveal failed. Please try again.");
    } finally {
      setBusy(null);
    }
  }

  async function toProspects(ids: string[], analyze: boolean) {
    if (!ids.length) return;
    setBusy(analyze ? "analyze" : "save");
    try {
      const { prospectIds } = await leadsToProspects({ data: { leadIds: ids } });
      qc.invalidateQueries({ queryKey: ["lead-chat", chat] });
      qc.invalidateQueries({ queryKey: ["prospects"] });
      if (!analyze) {
        toast.success(`${prospectIds.length} saved to Prospects`);
        return;
      }
      if (prospectIds.length === 1) {
        const id = prospectIds[0]!;
        if (analyze) {
          try {
            await analyzeProspect({ data: { prospect_id: id } });
            toast.success("Analysis ready — review your outreach draft");
            await qc.invalidateQueries({ queryKey: ["me"] });
          } catch (e) {
            toast.error(e instanceof Error && e.message.includes("NO_CREDITS") ? "Out of analysis credits. Lead saved; analyze later." : "Analysis failed. Lead saved; try again in its workspace.");
          }
        }
        navigate({ to: "/prospects/$id", params: { id } });
        return;
      }
      let ok = 0;
      for (const [i, id] of prospectIds.entries()) {
        toast.loading(`Analyzing ${i + 1} of ${prospectIds.length}…`, { id: "bulk" });
        try {
          await analyzeProspect({ data: { prospect_id: id } });
          ok++;
        } catch (e) {
          const msg = e instanceof Error ? e.message : "";
          if (msg.includes("NO_CREDITS")) {
            toast.error("Out of analysis credits — remaining prospects were saved.", { id: "bulk" });
            break;
          }
        }
      }
      toast.success(`Analyzed ${ok} of ${prospectIds.length} prospects; all saved`, { id: "bulk" });
      qc.invalidateQueries({ queryKey: ["me"] });
      navigate({ to: "/prospects" });
    } catch {
      toast.error("Something went wrong. Please try again.");
    } finally {
      setBusy(null);
      setSelected(new Set());
    }
  }

  async function removeChat(id: string) {
    await deleteLeadChat({ data: { id } });
    qc.invalidateQueries({ queryKey: ["lead-chats"] });
    if (id === chat) navigate({ to: "/leads", search: {} });
  }

  const messages = thread.data?.messages ?? [];
  const leadsByMsg = new Map<string, Lead[]>();
  for (const l of thread.data?.leads ?? []) {
    if (!l.message_id) continue;
    leadsByMsg.set(l.message_id, [...(leadsByMsg.get(l.message_id) ?? []), l]);
  }
  const empty = !chat && !pending;

  return (
    <AppShell title="Discover" subtitle="Describe your ideal client and review matching businesses.">
      <div className="grid gap-4 lg:grid-cols-[240px_minmax(0,1fr)]">
        {/* Saved chats */}
        <aside className="hidden rounded-xl border bg-card p-3 lg:block">
          <Button className="mb-3 w-full" onClick={() => navigate({ to: "/leads", search: {} })}>
            <Plus className="mr-1 h-4 w-4" /> New search
          </Button>
          <div className="mb-3 rounded-lg bg-accent px-3 py-2 text-xs text-accent-foreground">
            Lead credits: <b>{usage.data ? usage.data.limit - usage.data.used : "–"}</b> of {usage.data?.limit ?? "–"} left
          </div>
          <div className="space-y-1">
            {(chats.data ?? []).map((c) => (
              <div
                key={c.id}
                className={cn(
                  "group flex items-center gap-2 rounded-md px-2 py-1.5 text-sm hover:bg-muted",
                  c.id === chat && "bg-muted font-medium",
                )}
              >
                <MessageSquare className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                <button className="flex-1 truncate text-left" onClick={() => navigate({ to: "/leads", search: { chat: c.id } })}>
                  {c.title}
                </button>
                <button
                  aria-label="Delete chat"
                  className="opacity-0 transition group-hover:opacity-100"
                  onClick={() => removeChat(c.id)}
                >
                  <Trash2 className="h-3.5 w-3.5 text-muted-foreground hover:text-destructive" />
                </button>
              </div>
            ))}
            {chats.data?.length === 0 && <p className="px-2 text-xs text-muted-foreground">No saved searches yet.</p>}
          </div>
        </aside>

        {/* Chat */}
        <section className="flex min-h-[70vh] min-w-0 flex-col rounded-xl border bg-card">
          <div className="min-w-0 flex-1 space-y-6 overflow-y-auto p-4 md:p-6">
            {empty && (
              <div className="mx-auto max-w-xl py-10 text-center">
                <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-accent">
                  <Radar className="h-6 w-6 text-primary" />
                </div>
                <h2 className="text-xl font-semibold">Who do you want to reach?</h2>
                <p className="mt-1 text-sm text-muted-foreground">
                  Tell Rover the industry, company size, location and roles. Searching is free — revealing a contact uses 1 lead credit.
                </p>
                <div className="mt-6 grid gap-2 sm:grid-cols-2">
                  {SUGGESTIONS.map((s) => (
                    <button
                      key={s}
                      onClick={() => send(s)}
                      className="rounded-lg border p-3 text-left text-sm hover:border-primary hover:bg-accent"
                    >
                      {s}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {messages.map((m) =>
              m.role === "user" ? (
                <div key={m.id} className="flex justify-end">
                  <div className="max-w-[80%] rounded-2xl bg-primary px-4 py-2 text-sm text-primary-foreground">{m.content}</div>
                </div>
              ) : (
                <div key={m.id} className="space-y-3">
                  <div className="flex gap-3">
                    <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-accent">
                      <Radar className="h-4 w-4 text-primary" />
                    </div>
                    <div className="prose prose-sm max-w-none text-sm text-foreground [&_p]:my-1">
                      <ReactMarkdown>{m.content}</ReactMarkdown>
                    </div>
                  </div>
                  {leadsByMsg.get(m.id)?.length ? (
                    <LeadTable
                      leads={leadsByMsg.get(m.id)!}
                      selected={selected}
                      setSelected={setSelected}
                      busy={busy}
                      onReveal={reveal}
                      onAnalyze={(id) => toProspects([id], true)}
                      onEnrichLater={enrichLater}
                    />
                  ) : null}
                  {leadsByMsg.get(m.id)?.length ? <KnowledgeReceipt ids={(m as { used_knowledge?: string[] | null }).used_knowledge} /> : null}
                </div>
              ),
            )}

            {pending && (
              <>
                <div className="flex justify-end">
                  <div className="max-w-[80%] rounded-2xl bg-primary px-4 py-2 text-sm text-primary-foreground">{pending}</div>
                </div>
                <div className="flex items-center gap-2 text-sm text-muted-foreground">
                  <Loader2 className="h-4 w-4 animate-spin" /> Starting your search…
                </div>
              </>
            )}
            {activeJob && <SearchProgress job={activeJob} onCancel={cancel} />}
            {job.isError && <p className="text-sm text-destructive">We couldn't check this search's progress. If your session expired, sign in again to see the results.</p>}
            <div ref={bottomRef} />
          </div>

          {selected.size > 0 && (
            <div className="flex flex-wrap items-center gap-2 border-t bg-accent/50 px-4 py-2 text-sm">
              <span className="font-medium">{selected.size} selected</span>
              <Button size="sm" variant="outline" disabled={!!busy} onClick={() => toProspects([...selected], false)}>
                <UserPlus className="mr-1 h-4 w-4" /> Save to Prospects
              </Button>
              <Button size="sm" disabled={!!busy} onClick={() => toProspects([...selected], true)}>
                {busy === "analyze" ? <Loader2 className="mr-1 h-4 w-4 animate-spin" /> : <Sparkles className="mr-1 h-4 w-4" />}
                 Analyze selected · up to {selected.size} analysis credits
              </Button>
            </div>
          )}

          <form
            className="border-t p-3"
            onSubmit={(e) => {
              e.preventDefault();
              send();
            }}
          >
            <div className="flex items-end gap-2 rounded-xl border bg-background p-2 focus-within:ring-2 focus-within:ring-ring">
              <Textarea
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey) {
                    e.preventDefault();
                    send();
                  }
                }}
                placeholder="e.g. Gym owners in Manchester with under 50 staff"
                className="min-h-[44px] resize-none border-0 shadow-none focus-visible:ring-0"
                rows={1}
              />
              <Button type="submit" size="icon" disabled={!input.trim() || !!pending || !!activeJob} aria-label="Send">
                {pending ? <Loader2 className="h-4 w-4 animate-spin" /> : <ArrowUp className="h-4 w-4" />}
              </Button>
            </div>
          </form>
        </section>
      </div>
    </AppShell>
  );
}

type ReadyFilter = "all" | "ready" | "not_ready" | "later";

function LeadTable({
  leads,
  selected,
  setSelected,
  busy,
  onReveal,
  onAnalyze,
  onEnrichLater,
}: {
  leads: Lead[];
  selected: Set<string>;
  setSelected: (s: Set<string>) => void;
  busy: string | null;
  onReveal: (l: Lead) => void;
  onAnalyze: (id: string) => void;
  onEnrichLater: (l: Lead) => void;
}) {
  const [filter, setFilter] = useState<ReadyFilter>("all");
  const rows = leads.filter((l) => {
    const st = effectiveStatus(l);
    if (filter === "ready") return READINESS[st].ready;
    if (filter === "not_ready") return !READINESS[st].ready;
    if (filter === "later") return l.enrich_later;
    return true;
  });
  const allOn = rows.length > 0 && rows.every((l) => selected.has(l.id));
  const toggle = (id: string) => {
    const n = new Set(selected);
    if (n.has(id)) n.delete(id);
    else n.add(id);
    setSelected(n);
  };
  const counts = {
    all: leads.length,
    ready: leads.filter((l) => READINESS[effectiveStatus(l)].ready).length,
    not_ready: leads.filter((l) => !READINESS[effectiveStatus(l)].ready).length,
    later: leads.filter((l) => l.enrich_later).length,
  };
  const labels: Record<ReadyFilter, string> = { all: "All", ready: "Contact ready", not_ready: "No contact yet", later: "Enrich later" };
  return (
    <div className="min-w-0 space-y-2 md:ml-10">
      <div className="flex flex-wrap gap-1" role="group" aria-label="Contact readiness filter">
        {(Object.keys(labels) as ReadyFilter[]).map((k) => (
          <Button key={k} size="sm" variant={filter === k ? "secondary" : "ghost"} className="h-7 px-2 text-xs" aria-pressed={filter === k} onClick={() => setFilter(k)}>
            {labels[k]} · {counts[k]}
          </Button>
        ))}
      </div>
    <div className="overflow-x-auto rounded-lg border" data-testid="lead-results-scroll">
      <table className="w-full min-w-[960px] table-fixed text-sm">
        <thead className="bg-muted/50 text-xs text-muted-foreground">
          <tr>
            <th className="w-10 p-2">
              <Checkbox
                checked={allOn}
                onCheckedChange={() => {
                  const n = new Set(selected);
                  rows.forEach((l) => (allOn ? n.delete(l.id) : n.add(l.id)));
                  setSelected(n);
                }}
                aria-label="Select all"
              />
            </th>
            <th className="w-[19%] min-w-44 p-2 text-left font-medium">Person</th>
            <th className="w-[23%] min-w-52 p-2 text-left font-medium">Company</th>
            <th className="w-[24%] min-w-56 p-2 text-left font-medium">Contact</th>
            <th className="w-[18%] min-w-44 p-2 text-left font-medium">Why this matches</th>
            <th className="w-52 p-2 text-right font-medium">Actions</th>
          </tr>
        </thead>
        <tbody>
          {rows.length === 0 && (
            <tr>
              <td colSpan={6} className="p-4 text-center text-xs text-muted-foreground">No leads in this view.</td>
            </tr>
          )}
          {rows.map((l) => {
            const st = effectiveStatus(l);
            const chance = contactChance(l);
            const evidence = Array.isArray(l.provenance) ? (l.provenance as { evidence_url?: string | null }[]).find((p) => p?.evidence_url)?.evidence_url : null;
            return (
            <tr key={l.id} className="border-t align-top">
              <td className="p-2">
                <Checkbox checked={selected.has(l.id)} onCheckedChange={() => toggle(l.id)} aria-label="Select lead" />
              </td>
              <td className="p-2">
                <div className="truncate font-medium" title={[l.first_name, l.last_name].filter(Boolean).join(" ") || undefined}>{[l.first_name, l.last_name].filter(Boolean).join(" ") || "—"}</div>
                <div className="truncate text-xs text-muted-foreground" title={l.title ?? undefined}>{l.title ?? (l.first_name ? null : "No decision maker found yet")}</div>
              </td>
              <td className="p-2">
                <div className="truncate" title={l.company_name ?? undefined}>{l.company_name ?? "—"}</div>
                <div className="truncate text-xs text-muted-foreground" title={[l.industry, l.employee_count ? `${l.employee_count} staff` : null, l.city, l.country].filter(Boolean).join(" · ") || undefined}>
                  {[l.industry, l.employee_count ? `${l.employee_count} staff` : null, l.city, l.country].filter(Boolean).join(" · ")}
                </div>
              </td>
              <td className="p-2">
                <Badge variant={READINESS[st].ready ? "secondary" : "outline"} className="mb-1 px-1 text-[10px]">{READINESS[st].label}</Badge>
                {l.suppression_reason && <Badge variant="destructive" className="mb-1 ml-1 px-1 text-[10px]">Suppressed · {l.suppression_reason}</Badge>}
                {l.revealed ? (
                  <div className="space-y-1 text-xs">
                    {l.email ? (
                      <a href={`mailto:${l.email}`} className="flex min-w-0 flex-wrap items-center gap-1 text-primary hover:underline" title={l.email}>
                        <span className="flex min-w-0 max-w-full items-center gap-1"><Mail className="h-3 w-3 shrink-0" /><span className="truncate">{l.email}</span></span>
                        <Badge variant="secondary" className="shrink-0 px-1 text-[10px]">{st === "contact_verified" && !isGenericInbox(l.email) ? "Verified direct" : isGenericInbox(l.email) ? "General inbox" : "Public · unverified"}</Badge>
                      </a>
                    ) : (
                      <span className="text-muted-foreground">No public email found</span>
                    )}
                    {l.phone && <div className="text-muted-foreground">{l.phone}</div>}
                    {l.contact_confidence && <div className="text-muted-foreground">Confidence: {l.contact_confidence}</div>}
                    <div className="flex gap-2">
                      {l.contact_source_url && (
                        <a href={l.contact_source_url} target="_blank" rel="noreferrer nofollow" className="text-muted-foreground hover:text-primary">Source</a>
                      )}
                      {l.linkedin_url && (
                        <a href={l.linkedin_url} target="_blank" rel="noreferrer" aria-label="LinkedIn">
                          <Linkedin className="h-3.5 w-3.5 text-muted-foreground hover:text-primary" />
                        </a>
                      )}
                      {(l.company_website || l.company_domain) && (
                        <a href={l.company_website || `https://${l.company_domain}`} target="_blank" rel="noreferrer" aria-label="Website">
                          <Globe className="h-3.5 w-3.5 text-muted-foreground hover:text-primary" />
                        </a>
                      )}
                    </div>
                  </div>
                ) : (
                  <div className="text-xs text-muted-foreground">
                    {st === "contact_unavailable" ? "Checked — nothing public found" : `Not revealed · ${chance.label}`}
                  </div>
                )}
                {l.last_checked_at && <div className="mt-1 text-[10px] text-muted-foreground">Last checked {new Date(l.last_checked_at).toLocaleDateString()}</div>}
              </td>
              <td className="p-2 text-xs break-words"><details><summary className="cursor-pointer text-primary">Why this matches</summary><ul className="mt-1 space-y-1 text-muted-foreground">{[l.match_reason, l.industry, [l.city, l.country].filter(Boolean).join(", "), l.employee_count ? `${l.employee_count} employees` : null, l.title ? `${l.title} found` : null].filter(Boolean).map((fact) => <li key={fact}><Check className="mr-1 inline size-3 text-success" />{fact}</li>)}<li className="text-muted-foreground">{l.source === "web" ? "Public web research" : "Apollo"}{evidence ? <> · <a href={evidence} target="_blank" rel="noreferrer nofollow" className="text-primary hover:underline">where found</a></> : null} · Verify details before outreach</li></ul></details></td>
              <td className="p-2 text-right">
                <div className="flex flex-col items-end gap-1 whitespace-nowrap">
                {!l.revealed && st !== "contact_unavailable" && (
                  <Button size="sm" variant="outline" disabled={busy === l.id} onClick={() => onReveal(l)} title="A credit is used only if a contact is found">
                    {busy === l.id ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Eye className="mr-1 h-3.5 w-3.5" />}
                    Reveal · 1 lead credit
                  </Button>
                )}
                {!l.revealed && (
                  <Button size="sm" variant="ghost" disabled={!!busy} onClick={() => onEnrichLater(l)} aria-pressed={l.enrich_later}>
                    {l.enrich_later ? "Queued" : "Enrich later"}
                  </Button>
                )}
                <Button size="sm" variant="ghost" disabled={!!busy} onClick={() => onAnalyze(l.id)}>
                  <Sparkles className="mr-1 h-3.5 w-3.5" /> {l.prospect_id ? "Open" : "Analyze"}
                </Button>
                </div>
              </td>
            </tr>
            );
          })}
        </tbody>
      </table>
    </div>
    </div>
  );
}

type ProgressJob = { id: string; status: string; stage: string; found: number; created_at: string; next_attempt_at: string | null; attempts: number; error_code: string | null };

function SearchProgress({ job, onCancel }: { job: ProgressJob; onCancel: () => void }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  const secs = Math.max(0, Math.round((now - new Date(job.created_at).getTime()) / 1000));
  const retrying = job.status === "failed";
  const stage = retrying ? "Provider hiccup — retrying automatically" : STAGE_LABELS[job.stage] ?? "Working";
  return (
    <div role="status" aria-live="polite" className="rounded-xl border bg-card p-3 text-sm">
      <div className="flex items-center gap-2">
        <Loader2 className="h-4 w-4 animate-spin text-primary" />
        <span className="font-medium">{stage}…</span>
        <span className="ml-auto text-xs tabular-nums text-muted-foreground">{secs}s</span>
        <Button size="sm" variant="ghost" onClick={onCancel}>Stop</Button>
      </div>
      <p className="mt-1 text-xs text-muted-foreground">
        {job.found > 0 ? `${job.found} ${job.found === 1 ? "company" : "companies"} found so far, contact details not checked yet. ` : "Web searches usually take 15–45 seconds. "}
        You can leave this page: results found so far are saved, and the search picks up again when you come back.
        {retrying && job.attempts > 0 ? ` Attempt ${job.attempts + 1} of ${MAX_ATTEMPTS}.` : ""}
      </p>
    </div>
  );
}
