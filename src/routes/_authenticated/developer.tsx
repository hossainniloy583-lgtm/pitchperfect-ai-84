import { useEffect, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { KeyRound, Play, Plus, Webhook } from "lucide-react";
import { toast } from "sonner";
import { AppShell } from "@/components/app-shell";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { listWorkspaceOrgs } from "@/lib/workspaces.functions";
import { createOrgApiKey, createOrgWebhook, disableOrgWebhook, getDeveloperData, revokeOrgApiKey, runOrgWebhooks } from "@/lib/developer.functions";

export const Route = createFileRoute("/_authenticated/developer")({
  head: () => ({ meta: [
    { title: "Developer — Rover" }, { name: "description", content: "Manage organization API keys and signed outbound webhooks." }, { name: "robots", content: "noindex" },
    { property: "og:title", content: "Developer — Rover" }, { property: "og:description", content: "Manage organization API keys and signed outbound webhooks." }, { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" },
  ] }), component: DeveloperPage,
});

function SecretOnce({ label, value }: { label: string; value: string }) {
  return <div role="status" className="border border-warning bg-warning/10 p-4"><Label>{label} — shown once</Label><code className="mt-2 block break-all rounded bg-background p-3 text-xs">{value}</code><p className="mt-2 text-xs text-muted-foreground">Copy it now. Rover stores only a hash for API keys and encrypted webhook signing secrets.</p></div>;
}

function DeveloperPage() {
  const queryClient = useQueryClient();
  const { data: orgs } = useQuery({ queryKey: ["workspace-orgs"], queryFn: () => listWorkspaceOrgs() });
  const [orgId, setOrgId] = useState("");
  useEffect(() => { if (!orgId && orgs?.[0]) setOrgId(orgs[0].id); }, [orgId, orgs]);
  const { data, error, refetch } = useQuery({ queryKey: ["developer", orgId], queryFn: () => getDeveloperData({ data: { orgId } }), enabled: Boolean(orgId) });
  const [name, setName] = useState("Procurement integration");
  const [spaceId, setSpaceId] = useState("");
  const [scopes, setScopes] = useState<string[]>(["clients"]);
  const [expiry, setExpiry] = useState("90");
  const [keySecret, setKeySecret] = useState("");
  const [url, setUrl] = useState("https://example.com/rover-webhook");
  const [events, setEvents] = useState<string[]>(["report.shared"]);
  const [webhookSecret, setWebhookSecret] = useState("");
  const [busy, setBusy] = useState(false);
  const run = async (work: () => Promise<void>) => { setBusy(true); try { await work(); await refetch(); } catch (cause) { toast.error(cause instanceof Error ? cause.message : "Action failed"); } finally { setBusy(false); } };
  const toggle = (value: string, values: string[], set: (next: string[]) => void) => set(values.includes(value) ? values.filter(item => item !== value) : [...values, value]);
  return <AppShell title="Developer" subtitle="Owner/admin API access and signed outbound events">
    <div className="max-w-5xl space-y-5">
      <div className="max-w-sm"><Label htmlFor="developer-org">Organization</Label><select id="developer-org" className="mt-1 h-10 w-full rounded-md border border-input bg-background px-3 text-sm" value={orgId} onChange={event => setOrgId(event.target.value)}>{orgs?.map(org => <option key={org.id} value={org.id}>{org.name}</option>)}</select></div>
      {error && <p role="alert" className="text-sm text-destructive">{error.message}</p>}
      <Tabs defaultValue="keys"><TabsList className="max-w-full overflow-x-auto"><TabsTrigger value="keys">API keys</TabsTrigger><TabsTrigger value="webhooks">Webhooks</TabsTrigger><TabsTrigger value="logs">Delivery log</TabsTrigger></TabsList>
        <TabsContent value="keys" className="space-y-5">
          <section className="surface space-y-4 p-5"><div className="flex items-center gap-2"><KeyRound className="size-5 text-primary" /><h2 className="font-semibold">Create a read-only key</h2></div><div className="grid gap-4 sm:grid-cols-2"><div><Label htmlFor="key-name">Name</Label><Input id="key-name" value={name} onChange={event => setName(event.target.value)} /></div><div><Label htmlFor="key-expiry">Expires after days</Label><Input id="key-expiry" type="number" min={1} max={365} value={expiry} onChange={event => setExpiry(event.target.value)} /></div></div><div><Label htmlFor="key-client">Client restriction</Label><select id="key-client" className="mt-1 h-10 w-full rounded-md border border-input bg-background px-3 text-sm" value={spaceId} onChange={event => setSpaceId(event.target.value)}><option value="">All clients in this organization</option>{data?.spaces.map(space => <option key={space.id} value={space.id}>{space.name}</option>)}</select></div><fieldset><legend className="text-sm font-medium">Read scopes</legend><div className="mt-2 flex flex-wrap gap-3">{data?.resources.map(resource => <label key={resource} className="flex items-center gap-2 text-sm"><input type="checkbox" checked={scopes.includes(resource)} onChange={() => toggle(resource, scopes, setScopes)} />{resource}</label>)}</div></fieldset><Button disabled={busy || !orgId || !scopes.length} onClick={() => run(async () => { const result = await createOrgApiKey({ data: { orgId, name, spaceId: spaceId || null, scopes: scopes as ("clients" | "prospects" | "deals" | "reports")[], expiresDays: Number(expiry) } }); setKeySecret(result.secret); toast.success("API key created"); })}><Plus />Create API key</Button>{keySecret && <SecretOnce label="API key" value={keySecret} />}</section>
          <div className="overflow-x-auto border border-border"><table className="w-full min-w-[720px] text-left text-sm"><thead className="bg-secondary"><tr><th className="p-3">Name</th><th className="p-3">Scopes</th><th className="p-3">Expiry</th><th className="p-3">Last used</th><th className="p-3">Requests</th><th className="p-3"></th></tr></thead><tbody>{data?.keys.map(key => <tr key={key.id} className="border-t border-border"><td className="p-3">{key.name}{key.revoked_at && <span className="block text-xs text-destructive">Revoked</span>}</td><td className="p-3">{key.scopes.join(", ")}</td><td className="p-3">{key.expires_at ? new Date(key.expires_at).toLocaleDateString() : "Never"}</td><td className="p-3">{key.last_used_at ? new Date(key.last_used_at).toLocaleString() : "Never"}</td><td className="p-3">{key.requests}</td><td className="p-3">{!key.revoked_at && <Button size="sm" variant="outline" disabled={busy} onClick={() => run(async () => { await revokeOrgApiKey({ data: { orgId, keyId: key.id } }); await queryClient.invalidateQueries({ queryKey: ["org-audit"] }); toast.success("API key revoked"); })}>Revoke</Button>}</td></tr>)}</tbody></table></div>
        </TabsContent>
        <TabsContent value="webhooks" className="space-y-5"><section className="surface space-y-4 p-5"><div className="flex items-center gap-2"><Webhook className="size-5 text-primary" /><h2 className="font-semibold">Add an HTTPS endpoint</h2></div><p className="text-sm text-muted-foreground">Private addresses, credentials, non-standard ports, query strings and unsafe redirects are refused.</p><div><Label htmlFor="webhook-url">Endpoint URL</Label><Input id="webhook-url" type="url" value={url} onChange={event => setUrl(event.target.value)} /></div><fieldset><legend className="text-sm font-medium">Events</legend><div className="mt-2 grid gap-2 sm:grid-cols-2">{data?.events.map(event => <label key={event} className="flex items-center gap-2 text-sm"><input type="checkbox" checked={events.includes(event)} onChange={() => toggle(event, events, setEvents)} />{event}</label>)}</div></fieldset><Button disabled={busy || !orgId || !events.length} onClick={() => run(async () => { const result = await createOrgWebhook({ data: { orgId, url, events: events as ("client.created" | "approval.decided" | "report.shared" | "meeting.booked" | "hubspot.sync.finished")[] } }); setWebhookSecret(result.secret); toast.success("Webhook created"); })}><Plus />Add webhook</Button>{webhookSecret && <SecretOnce label="Signing secret" value={webhookSecret} />}</section><div className="space-y-3">{data?.endpoints.map(endpoint => <article key={endpoint.id} className="surface flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between"><div className="min-w-0"><p className="break-all text-sm font-medium">{endpoint.url}</p><p className="mt-1 text-xs text-muted-foreground">{endpoint.events.join(", ")}{endpoint.disabled_at ? ` · Disabled: ${endpoint.disabled_reason}` : ""}</p></div>{!endpoint.disabled_at && <Button variant="outline" size="sm" disabled={busy} onClick={() => run(async () => { await disableOrgWebhook({ data: { orgId, endpointId: endpoint.id } }); toast.success("Webhook disabled"); })}>Disable</Button>}</article>)}</div></TabsContent>
        <TabsContent value="logs" className="space-y-4"><div className="flex flex-wrap items-center justify-between gap-3"><p className="text-sm text-muted-foreground">Attempts and status codes only. Payloads contain IDs and counts, never bodies or contact details.</p><Button variant="outline" disabled={busy || !orgId} onClick={() => run(async () => { const result = await runOrgWebhooks({ data: { orgId } }); toast.success(`${result.delivered} delivered, ${result.failed} failed`); })}><Play />Run pending deliveries</Button></div><div className="overflow-x-auto border border-border"><table className="w-full min-w-[620px] text-left text-sm"><thead className="bg-secondary"><tr><th className="p-3">Time</th><th className="p-3">Event ID</th><th className="p-3">Attempt</th><th className="p-3">Status</th><th className="p-3">Error</th></tr></thead><tbody>{data?.logs.map(log => <tr key={log.id} className="border-t border-border"><td className="p-3">{new Date(log.created_at).toLocaleString()}</td><td className="max-w-56 truncate p-3 font-mono text-xs">{log.event_id}</td><td className="p-3">{log.attempt}</td><td className="p-3">{log.status_code ?? "—"}</td><td className="p-3">{log.error_code ?? "Delivered"}</td></tr>)}</tbody></table>{data?.logs.length === 0 && <p className="p-8 text-center text-sm text-muted-foreground">No deliveries yet.</p>}</div></TabsContent>
      </Tabs>
      <Button variant="link" asChild className="px-0"><Link to="/api-docs">Read the API documentation</Link></Button>
    </div>
  </AppShell>;
}
