import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Badge } from "@/components/ui/badge";
import { toast } from "sonner";
import { HUBSPOT_OUTCOMES } from "@/lib/hubspot";
import { disconnectHubSpotClient, getHubSpotClient, saveHubSpotMapping, setHubSpotSyncEnabled, startHubSpotOAuth, syncHubSpotNow } from "@/lib/hubspot.functions";

export function ClientHubSpotTab({ orgId, spaceId }: { orgId: string; spaceId: string }) {
  const scope = { orgId, spaceId };
  const queryClient = useQueryClient();
  const key = ["hubspot-client", scope.spaceId];
  const { data } = useQuery({ queryKey: key, queryFn: () => getHubSpotClient({ data: scope }) });
  const [stages, setStages] = useState<Record<string, string>>({});
  const invalidate = () => queryClient.invalidateQueries({ queryKey: key });
  const connect = useMutation({ mutationFn: () => startHubSpotOAuth({ data: scope }), onSuccess: result => { if (result.url) window.location.assign(result.url); }, onError: e => toast.error(e.message) });
  const toggle = useMutation({ mutationFn: (enabled: boolean) => setHubSpotSyncEnabled({ data: { ...scope, enabled } }), onSuccess: () => { invalidate(); toast.success("HubSpot sync preference saved"); }, onError: e => toast.error(e.message) });
  const mapping = useMutation({ mutationFn: ({ outcome, stage }: { outcome: string; stage: string }) => saveHubSpotMapping({ data: { ...scope, outcome, stage } }), onSuccess: () => { invalidate(); toast.success("Deal stage mapping saved"); }, onError: e => toast.error(e.message) });
  const sync = useMutation({ mutationFn: () => syncHubSpotNow({ data: scope }), onSuccess: result => { invalidate(); toast.success(`Sync finished: ${result.company_count + result.contact_count + result.deal_count} records pushed`); }, onError: e => { invalidate(); toast.error(e.message); } });
  const disconnect = useMutation({ mutationFn: () => disconnectHubSpotClient({ data: scope }), onSuccess: () => { invalidate(); toast.success("HubSpot disconnected"); }, onError: e => toast.error(e.message) });
  const connected = data?.connection?.status === "connected";
  return <div className="space-y-6">
    <div><h3 className="font-semibold">HubSpot sync</h3><p className="text-sm text-muted-foreground">Opt-in, one-way push for this client only: prospects to companies, contacts to contacts, and deals with your stage mappings.</p></div>
    {!data?.configured && <div className="space-y-2 rounded-lg border border-warning/30 bg-warning/10 p-3 text-sm"><p>HubSpot: not configured (app credentials missing)</p>{data?.encryptionConfigured === false && <p>HubSpot: not configured (encryption key missing)</p>}</div>}
    <div className="flex flex-wrap items-center gap-3">
      <Badge variant={connected ? "default" : "secondary"}>{connected ? "Connected" : "Not connected"}</Badge>
      {data?.connection?.portal_label && <span className="text-sm">{data.connection.portal_label}</span>}
      {!connected ? <Button size="sm" disabled={!data?.configured || connect.isPending} onClick={() => connect.mutate()}>Connect HubSpot</Button> : <Button size="sm" variant="outline" disabled={disconnect.isPending} onClick={() => { if (window.confirm("Disconnect HubSpot and stop scheduled sync?")) disconnect.mutate(); }}>Disconnect</Button>}
    </div>
    {connected && <>
      <div className="flex items-center justify-between gap-4 rounded-lg border p-4"><div><p className="text-sm font-medium">Push this client to HubSpot</p><p className="text-xs text-muted-foreground">Manual and scheduled sync. No HubSpot data is pulled into Rover.</p></div><Switch aria-label="Enable HubSpot sync" checked={data.connection?.sync_enabled ?? false} onCheckedChange={value => toggle.mutate(value)} /></div>
      <div className="space-y-3"><h4 className="text-sm font-medium">Deal stage mapping</h4><div className="grid gap-3 sm:grid-cols-3">{HUBSPOT_OUTCOMES.map(outcome => { const existing = data.mappings.find(row => row.outcome === outcome)?.hubspot_stage ?? ""; const value = stages[outcome] ?? existing; return <div key={outcome} className="space-y-2"><Label htmlFor={`hubspot-${outcome}`}>{outcome}</Label><div className="flex gap-2"><Input id={`hubspot-${outcome}`} value={value} onChange={e => setStages(old => ({ ...old, [outcome]: e.target.value }))} placeholder="HubSpot stage ID" /><Button size="sm" variant="outline" disabled={!value.trim() || mapping.isPending} onClick={() => mapping.mutate({ outcome, stage: value.trim() })}>Save</Button></div></div>; })}</div></div>
      <Button disabled={!data.connection?.sync_enabled || sync.isPending} onClick={() => sync.mutate()}><RefreshCw className={`size-4 ${sync.isPending ? "animate-spin" : ""}`} />{sync.isPending ? "Syncing…" : "Sync now"}</Button>
    </>}
    <div className="space-y-2"><h4 className="text-sm font-medium">Sync log</h4>{!data?.logs.length ? <p className="text-sm text-muted-foreground">No syncs yet.</p> : data.logs.map(log => <div key={log.id} className="rounded-lg border p-3 text-sm"><div className="flex flex-wrap items-center justify-between gap-2"><span>{log.trigger_kind} · {new Date(log.created_at).toLocaleString()}</span><Badge variant={log.status === "error" ? "destructive" : "outline"}>{log.status}</Badge></div><p className="mt-1 text-muted-foreground">{log.company_count} companies · {log.contact_count} contacts · {log.deal_count} deals · {log.error_count} errors</p>{log.errors.map((error, index) => <p key={index} className="mt-1 text-xs text-destructive">{error}</p>)}</div>)}</div>
  </div>;
}
