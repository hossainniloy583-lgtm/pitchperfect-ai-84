import { createFileRoute, Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useSuspenseQuery, queryOptions, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { toast } from "sonner";
import { Check, X, Send, LogOut } from "lucide-react";
import { getPortalHome, decideClientShare, sendPortalChat } from "@/lib/portal.functions";
import type { SharedSnapshot } from "@/lib/portal";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Input } from "@/components/ui/input";
import { supabase } from "@/integrations/supabase/client";
import { ClientReportView } from "@/components/client-report-view";
import type { ReportSnapshot } from "@/lib/client-reports";

const home = queryOptions({ queryKey: ["portal-home"], queryFn: () => getPortalHome() });
export const Route = createFileRoute("/_authenticated/portal")({
  loader: ({ context }) => context.queryClient.ensureQueryData(home),
  head: () => ({ meta: [{ title: "Client portal — Rover" }, { name: "description", content: "Your agency’s shared approvals and client updates." }, { property: "og:title", content: "Client portal — Rover" }, { property: "og:description", content: "Your agency’s shared approvals and client updates." }, { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" }, { name: "robots", content: "noindex,nofollow" }] }),
  component: PortalPage,
});

function PortalPage() {
  const { data } = useSuspenseQuery(home);
  const qc = useQueryClient();
  const decide = useServerFn(decideClientShare), send = useServerFn(sendPortalChat);
  const [comments, setComments] = useState<Record<string, string>>({}), [message, setMessage] = useState(""), [busy, setBusy] = useState(false);
  async function act(input: { itemId?: string; requestId?: string; decision: "approved" | "rejected"; comment?: string | undefined }) {
    setBusy(true); try { await decide({ data: input }); await qc.invalidateQueries({ queryKey: ["portal-home"] }); toast.success("Decision saved"); } catch (e) { toast.error(e instanceof Error ? e.message : "Could not save decision"); } finally { setBusy(false); }
  }
  if (!data) return <main className="app-theme min-h-screen bg-background p-8"><h1 className="text-2xl font-semibold">Client portal</h1><p className="mt-3 text-muted-foreground">No client portal is assigned to this account.</p><Button asChild className="mt-6"><Link to="/dashboard">Back to Rover</Link></Button></main>;
  return <div className="app-theme min-h-screen bg-background text-foreground">
    <header className="border-b border-border bg-card"><div className="mx-auto flex max-w-5xl items-center justify-between gap-4 px-5 py-5"><div className="flex min-w-0 items-center gap-3">{data.branding.logoUrl && <img src={data.branding.logoUrl} alt={`${data.space.name} logo`} className="size-12 object-contain" />}<div className="min-w-0"><h1 className="break-words text-xl font-semibold">{data.space.name}</h1><div className="flex items-center gap-2 text-sm text-muted-foreground">{data.agencyLogo && <img src={data.agencyLogo} alt="Agency logo" className="size-5 object-contain" />}{data.agencyName}</div></div></div><Button variant="ghost" size="icon" aria-label="Sign out" onClick={async () => { await qc.cancelQueries(); qc.clear(); await supabase.auth.signOut(); window.location.assign("/login"); }}><LogOut className="size-4" /></Button></div></header>
    <main className="mx-auto max-w-5xl space-y-8 px-5 py-8">
      {data.space.archived_at && <p className="text-warning">This client account is archived. Shared items are read-only.</p>}
      <section><h2 className="text-lg font-semibold">Latest report</h2>{data.reports[0] ? <ClientReportView report={{ ...data.reports[0], snapshot: data.reports[0].snapshot as ReportSnapshot }} branding={data.branding} /> : <p className="mt-3 text-sm text-muted-foreground">No report has been shared yet.</p>}</section>
      <section><h2 className="mb-4 text-lg font-semibold">Awaiting your approval</h2>{!data.requests.length && <p className="text-muted-foreground">No approval requests yet.</p>}<div className="space-y-6">{data.requests.map(r => <div key={r.id}><div className="mb-3 flex flex-wrap items-center justify-between gap-3"><h3 className="font-medium">{r.title} <span className="text-sm text-muted-foreground">· {r.status}</span></h3>{r.status === "pending" && <Button variant="outline" disabled={busy || Boolean(data.space.archived_at)} onClick={() => act({ requestId: r.id, decision: "approved" })}><Check className="size-4" />Approve all</Button>}</div><div className="grid gap-4 md:grid-cols-2">{data.items.filter(i => i.request_id === r.id).map(i => { const s = i.snapshot as SharedSnapshot; return <article key={i.id} className="min-w-0 rounded-lg border border-border bg-card p-5"><h4 className="font-medium">{s.company || s.subject || s.channel || "Draft"}</h4>{s.website && <a href={/^https?:\/\//.test(s.website) ? s.website : undefined} rel="noreferrer" target="_blank" className="mt-1 block break-all text-sm text-primary">{s.website}</a>}<p className="mt-1 text-sm text-muted-foreground">{[s.industry, s.location].filter(Boolean).join(" · ")}{s.fitScore != null ? ` · Fit ${s.fitScore}/100` : ""}</p>{s.sender && <p className="mt-3 rounded-md bg-secondary px-3 py-2 text-xs">From {s.sender.fromName} &lt;{s.sender.fromEmail}&gt; · {s.sender.verified ? "verified" : "not verified"}</p>}<p className="mt-3 whitespace-pre-wrap break-words text-sm">{s.body || s.reason}</p>{s.contacts?.map((c, n) => <p key={n} className="mt-2 break-all text-sm text-muted-foreground">{c.name} {c.email}</p>)}<p className="mt-4 text-sm font-medium capitalize">{i.decision}</p>{i.decision_comment && <p className="mt-2 text-sm">{i.decision_comment}</p>}{i.decision === "pending" && !data.space.archived_at && <><Textarea aria-label={`Comment for ${s.channel || s.company || "item"}`} placeholder="Comment (required to reject)" value={comments[i.id] ?? ""} onChange={e => setComments(v => ({ ...v, [i.id]: e.target.value }))} className="mt-3" /><div className="mt-3 flex flex-wrap gap-2"><Button disabled={busy} onClick={() => act({ itemId: i.id, decision: "approved", comment: comments[i.id] })}><Check className="size-4" />Approve</Button><Button variant="outline" disabled={busy || !comments[i.id]?.trim()} onClick={() => act({ itemId: i.id, decision: "rejected", comment: comments[i.id] })}><X className="size-4" />Reject</Button></div></>}</article>; })}</div></div>)}</div></section>
      <section className="grid gap-8 md:grid-cols-2"><div><h2 className="mb-3 text-lg font-semibold">Shared tasks</h2>{data.tasks.map(t => <p className="border-b border-border py-3 text-sm" key={t.id}>{t.title}</p>)}{!data.tasks.length && <p className="text-sm text-muted-foreground">No shared tasks.</p>}</div><div><h2 className="mb-3 text-lg font-semibold">Shared documents</h2>{data.docs.map(d => <details key={d.id} className="border-b border-border py-3"><summary className="cursor-pointer font-medium">{d.title}</summary><DocText value={d.body} /></details>)}{!data.docs.length && <p className="text-sm text-muted-foreground">No shared documents.</p>}</div></section>
      {data.channel && <section><h2 className="mb-3 text-lg font-semibold">Client chat · {data.channel.name}</h2><div className="max-h-80 space-y-3 overflow-y-auto border-y border-border py-4">{data.messages.map(m => <p key={m.id} className="whitespace-pre-wrap break-words text-sm">{m.body}</p>)}</div><form className="mt-4 flex gap-2" onSubmit={async e => { e.preventDefault(); if (!data.channel || !message.trim()) return; setBusy(true); try { await send({ data: { channelId: data.channel.id, body: message } }); setMessage(""); await qc.invalidateQueries({ queryKey: ["portal-home"] }); } catch (e) { toast.error(e instanceof Error ? e.message : "Could not send"); } finally { setBusy(false); } }}><Input aria-label="Client chat message" value={message} onChange={e => setMessage(e.target.value)} maxLength={8000} /><Button type="submit" size="icon" aria-label="Send message" disabled={busy || Boolean(data.space.archived_at)}><Send className="size-4" /></Button></form></section>}
    </main>
  </div>;
}

function DocText({ value }: { value: unknown }) {
  function text(node: unknown): string { if (!node || typeof node !== "object") return ""; const n = node as { text?: string; content?: unknown[] }; return n.text ?? (n.content ?? []).map(text).join("\n"); }
  return <p className="mt-3 whitespace-pre-wrap break-words text-sm text-muted-foreground">{text(value)}</p>;
}