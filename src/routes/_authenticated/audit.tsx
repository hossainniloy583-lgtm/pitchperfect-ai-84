import { useEffect, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { Download } from "lucide-react";
import { toast } from "sonner";
import { AppShell } from "@/components/app-shell";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { exportOrgAudit, listOrgAudit } from "@/lib/audit.functions";
import { listWorkspaceOrgs } from "@/lib/workspaces.functions";
import { RetentionPanel } from "@/components/retention-panel";

export const Route = createFileRoute("/_authenticated/audit")({
  head: () => ({ meta: [
    { title: "Organization Audit — Rover" },
    { name: "description", content: "Search body-free organization activity and export an audited CSV." },
    { name: "robots", content: "noindex" },
    { property: "og:title", content: "Organization Audit — Rover" },
    { property: "og:description", content: "Search body-free organization activity and export an audited CSV." },
    { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" },
  ] }),
  component: AuditPage,
});

function AuditPage() {
  const { data: orgs } = useQuery({ queryKey: ["workspace-orgs"], queryFn: () => listWorkspaceOrgs() });
  const [orgId, setOrgId] = useState("");
  const [actorId, setActorId] = useState("");
  const [spaceId, setSpaceId] = useState("");
  const [action, setAction] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (!orgId && orgs?.[0]) setOrgId(orgs[0].id); }, [orgId, orgs]);
  const filters = { orgId, actorId: actorId || undefined, spaceId: spaceId || undefined, action: action || undefined, from: from || undefined, to: to || undefined };
  const { data: rows, error, refetch } = useQuery({ queryKey: ["org-audit", filters], queryFn: () => listOrgAudit({ data: filters }), enabled: Boolean(orgId) });
  const download = async () => {
    setBusy(true);
    try {
      const result = await exportOrgAudit({ data: filters });
      const url = URL.createObjectURL(new Blob([result.csv], { type: "text/csv;charset=utf-8" }));
      const anchor = document.createElement("a"); anchor.href = url; anchor.download = result.filename; anchor.click();
      URL.revokeObjectURL(url); toast.success("Audit CSV downloaded and export recorded"); await refetch();
    } catch (cause) { toast.error(cause instanceof Error ? cause.message : "Export failed"); }
    finally { setBusy(false); }
  };
  return <AppShell title="Organization audit" subtitle="Append-only, body-free activity for owners and admins">
    <div className="mb-5 grid gap-3 sm:grid-cols-2 xl:grid-cols-6">
      <div className="xl:col-span-2"><Label htmlFor="audit-org">Organization</Label><select id="audit-org" className="mt-1 h-10 w-full rounded-md border border-input bg-background px-3 text-sm" value={orgId} onChange={event => setOrgId(event.target.value)}>{orgs?.map(org => <option key={org.id} value={org.id}>{org.name}</option>)}</select></div>
      <div><Label htmlFor="audit-person">Person ID</Label><Input id="audit-person" value={actorId} onChange={event => setActorId(event.target.value)} placeholder="All people" /></div>
      <div><Label htmlFor="audit-client">Client ID</Label><Input id="audit-client" value={spaceId} onChange={event => setSpaceId(event.target.value)} placeholder="All clients" /></div>
      <div><Label htmlFor="audit-action">Action</Label><Input id="audit-action" value={action} onChange={event => setAction(event.target.value)} placeholder="e.g. sender" /></div>
      <div><Label htmlFor="audit-from">From</Label><Input id="audit-from" type="date" value={from} onChange={event => setFrom(event.target.value)} /></div>
      <div><Label htmlFor="audit-to">To</Label><Input id="audit-to" type="date" value={to} onChange={event => setTo(event.target.value)} /></div>
    </div>
    <div className="mb-4 flex items-center justify-between gap-3"><p className="text-sm text-muted-foreground">Up to 500 events. No message bodies, drafts, notes or contact details.</p><Button onClick={download} disabled={!orgId || busy}><Download />Export CSV</Button></div>
    {error && <p role="alert" className="text-sm text-destructive">{error.message}</p>}
    {orgId && <RetentionPanel orgId={orgId} />}
    <div className="overflow-x-auto border border-border"><table className="w-full min-w-[760px] text-left text-sm"><thead className="bg-secondary text-xs text-muted-foreground"><tr><th className="p-3">Time</th><th className="p-3">Actor</th><th className="p-3">Action</th><th className="p-3">Target</th><th className="p-3">Client</th><th className="p-3">Metadata</th></tr></thead><tbody>{rows?.map(row => <tr key={`${row.created_at}-${row.action}-${row.target_id}`} className="border-t border-border align-top"><td className="p-3 whitespace-nowrap">{new Date(row.created_at).toLocaleString()}</td><td className="max-w-36 truncate p-3 font-mono text-xs" title={row.actor_id ?? "System"}>{row.actor_id ?? "System"}</td><td className="p-3">{row.action}</td><td className="p-3"><span>{row.target_type}</span><span className="block max-w-40 truncate font-mono text-xs text-muted-foreground">{row.target_id}</span></td><td className="max-w-36 truncate p-3 font-mono text-xs">{row.space_id ?? "Org-wide"}</td><td className="max-w-64 truncate p-3 font-mono text-xs" title={JSON.stringify(row.metadata)}>{JSON.stringify(row.metadata)}</td></tr>)}</tbody></table>{rows?.length === 0 && <p className="p-8 text-center text-sm text-muted-foreground">No matching audit events.</p>}</div>
  </AppShell>;
}
