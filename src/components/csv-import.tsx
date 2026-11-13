import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Upload } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { guessMapping, mapRows, parseCsv, type CsvDuplicateAction, type ImportRow, type RowIssue } from "@/lib/crm";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { importPipelineCsv } from "@/lib/crm.functions";

type Summary = {
  total: number; created: number; updated: number; skipped: number; errors: { row: string; message: string }[];
  matches: { key: string; row: string; existingId: string; existingName: string }[]; canCreateAnyway: boolean;
};

async function hash(text: string) {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export function CsvImport({ enabled, onLocked }: { enabled: boolean; onLocked: () => void }) {
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [rows, setRows] = useState<ImportRow[]>([]);
  const [issues, setIssues] = useState<RowIssue[]>([]);
  const [fileHash, setFileHash] = useState("");
  const [preview, setPreview] = useState<Summary | null>(null);
  const [done, setDone] = useState<Summary | null>(null);
  const [busy, setBusy] = useState(false);
  const [decisions, setDecisions] = useState<Record<string, CsvDuplicateAction>>({});
  const [applyToAll, setApplyToAll] = useState<CsvDuplicateAction>("merge");

  async function onFile(file: File) {
    setPreview(null); setDone(null); setDecisions({}); setApplyToAll("merge");
    if (file.size > 2_000_000) { toast.error("File is too large (max 2 MB)."); return; }
    const text = await file.text();
    const [header, ...body] = parseCsv(text);
    if (!header) { toast.error("That file is empty."); return; }
    const mapping = guessMapping(header);
    if (mapping.business_name == null) { toast.error("Add a 'Business' or 'Company' column."); return; }
    const m = mapRows(body.slice(0, 2000), mapping);
    setRows(m.rows); setIssues(m.issues); setFileHash(await hash(text));
    setBusy(true);
    try { setPreview(await importPipelineCsv({ data: { rows: m.rows, fileHash: await hash(text), dryRun: true } })); }
    catch (e) { toast.error(e instanceof Error ? e.message : "Could not check the file"); }
    finally { setBusy(false); }
  }

  async function commit() {
    setBusy(true);
    try {
      const r = await importPipelineCsv({ data: { rows, fileHash, dryRun: false, decisions } });
      setDone(r); qc.invalidateQueries({ queryKey: ["prospects"] });
      toast.success(`Imported: ${r.created} new, ${r.updated} updated`);
    } catch (e) { toast.error(e instanceof Error ? e.message : "Import failed"); }
    finally { setBusy(false); }
  }

  return (
    <Dialog open={open} onOpenChange={(o) => { setOpen(o); if (!o) { setRows([]); setPreview(null); setDone(null); setDecisions({}); } }}>
      <DialogTrigger asChild>
        <Button variant="outline" size="sm" onClick={(e) => { if (!enabled) { e.preventDefault(); onLocked(); } }}><Upload className="size-4" /> Import</Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader><DialogTitle>Import prospects from CSV</DialogTitle></DialogHeader>
        <p className="text-sm text-muted-foreground">Rows match existing prospects by Rover ID, then website, then name and city — importing the same file twice won't create duplicates. Empty cells never overwrite your data.</p>
        <input type="file" accept=".csv,text/csv" aria-label="CSV file" onChange={(e) => e.target.files?.[0] && onFile(e.target.files[0])} className="text-sm" />
        {preview && !done && (
          <div className="rounded-md border border-border p-3 text-sm">
            <p>{preview.total} rows · <b>{preview.created}</b> new · <b>{preview.updated}</b> existing matches · {preview.skipped} repeated file rows</p>
            {preview.matches.length > 0 && <div className="mt-3 space-y-3">
              <p className="font-medium">Already in this account</p>
              <div className="flex items-center gap-2"><span className="text-xs text-muted-foreground">Apply to all</span><Select value={applyToAll} onValueChange={(value: CsvDuplicateAction) => { setApplyToAll(value); setDecisions(Object.fromEntries(preview.matches.map((match) => [match.key, value]))); }}><SelectTrigger aria-label="Apply duplicate choice to all"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="merge">Merge</SelectItem><SelectItem value="skip">Skip</SelectItem>{preview.canCreateAnyway && <SelectItem value="create">Create anyway</SelectItem>}</SelectContent></Select></div>
              <ul className="max-h-64 space-y-2 overflow-auto">{preview.matches.map((match) => <li key={match.key} className="flex flex-col gap-2 rounded border border-border p-2 sm:flex-row sm:items-center sm:justify-between"><span className="min-w-0 text-xs"><b>{match.row}</b><br /><span className="text-muted-foreground">matches {match.existingName}</span></span><Select value={decisions[match.key] ?? "merge"} onValueChange={(value: CsvDuplicateAction) => setDecisions((current) => ({ ...current, [match.key]: value }))}><SelectTrigger aria-label={`Duplicate choice for ${match.row}`} className="w-full sm:w-40"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="merge">Merge</SelectItem><SelectItem value="skip">Skip</SelectItem>{preview.canCreateAnyway && <SelectItem value="create">Create anyway</SelectItem>}</SelectContent></Select></li>)}</ul>
            </div>}
            {issues.length > 0 && <ul className="mt-2 max-h-32 overflow-auto text-xs text-muted-foreground">{issues.slice(0, 20).map((i, n) => <li key={n}>Row {i.row}: {i.message}</li>)}</ul>}
            <Button className="mt-3" size="sm" disabled={busy || !rows.length} onClick={commit}>Import {rows.length} rows</Button>
          </div>
        )}
        {done && <p className="text-sm">Done: {done.created} created, {done.updated} updated{done.errors.length ? `, ${done.errors.length} failed` : ""}.</p>}
      </DialogContent>
    </Dialog>
  );
}
