import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { getOrgRetention, saveOrgRetention } from "@/lib/retention.functions";
import { RETENTION_DEFAULTS, type RetentionSettings } from "@/lib/retention";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import { Label } from "./ui/label";

export function RetentionPanel({ orgId }: { orgId: string }) {
  const query = useQuery({ queryKey: ["org-retention", orgId], queryFn: () => getOrgRetention({ data: { orgId } }), enabled: Boolean(orgId) });
  const [settings, setSettings] = useState<RetentionSettings>({ ...RETENTION_DEFAULTS });
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (query.data) setSettings({ auditDays: query.data.auditDays, syncLogDays: query.data.syncLogDays, notificationDays: query.data.notificationDays, reportLinkDays: query.data.reportLinkDays }); }, [query.data]);
  const save = async () => {
    setBusy(true);
    try { await saveOrgRetention({ data: { orgId, ...settings } }); await query.refetch(); toast.success("Retention settings saved"); }
    catch (error) { toast.error(error instanceof Error ? error.message : "Could not save retention"); }
    finally { setBusy(false); }
  };
  const fields = [["auditDays", "Audit events", 90], ["syncLogDays", "HubSpot sync logs", 7], ["notificationDays", "Notifications", 7], ["reportLinkDays", "Expired report links", 1]] as const;
  return <section className="mb-6 border-y border-border py-5"><h2 className="text-sm font-medium">Data retention</h2><p className="mt-1 text-xs text-muted-foreground">The daily secured job deletes only expired audit events, sync logs, notifications and expired report links, in batches. Core client data is never touched.</p><div className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">{fields.map(([key, label, min]) => <div key={key}><Label htmlFor={`retention-${key}`}>{label} (days)</Label><Input id={`retention-${key}`} className="mt-1.5" type="number" min={min} value={settings[key]} onChange={event => setSettings(old => ({ ...old, [key]: Number(event.target.value) }))} /></div>)}</div><Button className="mt-4" size="sm" disabled={busy || !query.data} onClick={save}>{busy ? "Saving…" : "Save retention"}</Button></section>;
}
