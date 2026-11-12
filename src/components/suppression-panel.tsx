import { useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ShieldBan, Trash2, Upload } from "lucide-react";
import { toast } from "sonner";
import { addSuppressions, listSuppressions, removeSuppression } from "@/lib/suppression.functions";
import { parseSuppressionCsv } from "@/lib/suppression";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import { Label } from "./ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "./ui/select";
import { Badge } from "./ui/badge";

type Scope = { orgId: string; spaceId: string };

export function SuppressionPanel({ scope, allowOrgWide = false }: { scope?: Scope; allowOrgWide?: boolean }) {
  const [kind, setKind] = useState<"email" | "domain">("domain");
  const [value, setValue] = useState("");
  const [orgWide, setOrgWide] = useState(false);
  const [busy, setBusy] = useState(false);
  const file = useRef<HTMLInputElement>(null);
  const effectiveScope = scope && !orgWide ? scope : scope ? { orgId: scope.orgId, spaceId: scope.spaceId } : undefined;
  const query = useQuery({ queryKey: ["suppressions", scope ?? "personal"], queryFn: () => listSuppressions({ data: { scope } }) });
  const canRemove = !query.data?.role || ["owner", "admin", "manager"].includes(query.data.role);
  const save = async (entries: { kind: "email" | "domain"; value: string }[]) => {
    setBusy(true);
    try {
      if (scope && orgWide) {
        // Org-wide writes use the same role-checked RPC with a null space; reads remain scoped to this client plus org.
        const { supabase } = await import("@/integrations/supabase/client");
        const { error } = await supabase.rpc("suppression_command", { _action: entries.length === 1 ? "add" : "import", _data: { orgId: scope.orgId, spaceId: null, ...(entries.length === 1 ? { entry: entries[0] } : { entries }) } });
        if (error) throw error;
      } else await addSuppressions({ data: { scope: effectiveScope, entries } });
      setValue(""); await query.refetch(); toast.success(`${entries.length} suppression${entries.length === 1 ? "" : "s"} saved`);
    } catch (error) { toast.error(error instanceof Error ? error.message : "Could not save suppression"); }
    finally { setBusy(false); if (file.current) file.current.value = ""; }
  };
  const upload = async (selected?: File) => {
    if (!selected) return;
    if (selected.size > 1_000_000) { toast.error("CSV must be 1 MB or smaller"); return; }
    try { await save(parseSuppressionCsv(await selected.text())); } catch (error) { toast.error(error instanceof Error ? error.message : "Invalid CSV"); setBusy(false); }
  };
  const remove = async (id: string, entryOrgWide: boolean) => {
    try { await removeSuppression({ data: { scope, id, orgWide: entryOrgWide } }); await query.refetch(); toast.success("Suppression removed"); }
    catch (error) { toast.error(error instanceof Error ? error.message : "Could not remove suppression"); }
  };
  const entries = query.data?.entries ?? [];
  return <section className="space-y-4">
    <div><h2 className="flex items-center gap-2 text-sm font-medium"><ShieldBan className="size-4" />Do-not-contact suppression</h2><p className="mt-1 text-xs text-muted-foreground">Emails are stored as a hash and masked display. Members can add entries; only managers and above can remove them.</p></div>
    {allowOrgWide && <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={orgWide} onChange={event => setOrgWide(event.target.checked)} />Apply new entries across the entire organization</label>}
    <div className="grid gap-3 sm:grid-cols-[10rem_1fr_auto] sm:items-end">
      <div><Label htmlFor="suppression-kind">Type</Label><Select value={kind} onValueChange={(next: "email" | "domain") => setKind(next)}><SelectTrigger id="suppression-kind" className="mt-1.5"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="domain">Domain</SelectItem><SelectItem value="email">Email</SelectItem></SelectContent></Select></div>
      <div><Label htmlFor="suppression-value">{kind === "email" ? "Email" : "Domain"}</Label><Input id="suppression-value" className="mt-1.5" value={value} onChange={event => setValue(event.target.value)} placeholder={kind === "email" ? "person@example.com" : "example.com"} /></div>
      <Button disabled={busy || !value.trim()} onClick={() => save([{ kind, value }]).catch(error => toast.error(error.message))}>Add</Button>
    </div>
    <div><input ref={file} className="hidden" type="file" accept=".csv,text/csv" aria-label="Suppression CSV" onChange={event => upload(event.target.files?.[0])} /><Button variant="outline" size="sm" disabled={busy} onClick={() => file.current?.click()}><Upload className="size-4" />Upload CSV</Button><span className="ml-2 text-xs text-muted-foreground">Up to 500 rows: email/domain columns or kind,value.</span></div>
    <div className="space-y-2">{entries.map((entry: { id: string; display: string; org_id: string | null; space_id: string | null }) => {
      const entryOrgWide = Boolean(entry.org_id && !entry.space_id);
      return <div key={entry.id} className="flex min-w-0 items-center justify-between gap-2 rounded-md border border-border p-3 text-sm"><div className="min-w-0"><span className="block truncate font-mono text-xs">{entry.display}</span><Badge variant="outline" className="mt-1">{entryOrgWide ? "Org list" : entry.space_id ? "Client list" : "Personal list"}</Badge></div>{canRemove && <Button size="icon" variant="ghost" aria-label={`Remove ${entry.display}`} onClick={() => remove(entry.id, entryOrgWide)}><Trash2 className="size-4" /></Button>}</div>;
    })}{query.data && !entries.length && <p className="text-sm text-muted-foreground">No suppressed emails or domains in this scope.</p>}</div>
  </section>;
}
