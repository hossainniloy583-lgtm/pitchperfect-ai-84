import { useEffect, useState } from "react";
import { ArrowDown, ArrowUp, GripVertical, Plus } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { reorderStatuses, saveStatus } from "@/lib/work.functions";
import { statusMinimumIssue, type UiStatus } from "@/lib/work-ui";

type Draft = UiStatus & { fresh?: boolean };
const colors = ["gray", "blue", "amber", "green", "red", "violet"] as const;
function returnedId(value: unknown) {
  const record = value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : undefined;
  if (typeof record?.["id"] === "string") return record["id"];
  throw new Error("The status was saved but its identifier was unavailable. Refresh before reordering.");
}

export function WorkspaceStatusEditor({ open, onOpenChange, orgId, spaceId, statuses, onSaved }: {
  open: boolean; onOpenChange: (open: boolean) => void; orgId: string; spaceId: string;
  statuses: UiStatus[]; onSaved: () => Promise<unknown>;
}) {
  const [drafts, setDrafts] = useState<Draft[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => { if (open) { setDrafts(statuses.map(status => ({ ...status }))); setError(""); } }, [open, statuses]);
  const minimumIssue = statusMinimumIssue(drafts);
  function patch(id: string, value: Partial<Draft>) { setDrafts(current => current.map(item => item.id === id ? { ...item, ...value } : item)); }
  function move(index: number, target: number) {
    if (target < 0 || target >= drafts.length) return;
    setDrafts(current => { const next = [...current]; const [item] = next.splice(index, 1); if (!item) return current; next.splice(target, 0, item); return next; });
  }
  async function save() {
    if (minimumIssue || busy) { setError(minimumIssue ?? ""); return; }
    setBusy(true); setError("");
    try {
      const ids: string[] = [];
      for (const [index, draft] of drafts.entries()) {
        const result = await saveStatus({ data: { orgId, spaceId, ...(draft.fresh ? {} : { statusId: draft.id }), name: draft.name, color: draft.color as typeof colors[number], category: draft.category, position: index } });
        ids.push(returnedId(result));
      }
      await reorderStatuses({ data: { orgId, spaceId, ids } });
      await onSaved(); toast.success("Statuses saved"); onOpenChange(false);
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : "Statuses could not be saved.";
      setError(message); toast.error(message);
    } finally { setBusy(false); }
  }

  return <Dialog open={open} onOpenChange={onOpenChange}><DialogContent className="app-theme max-h-[90dvh] overflow-y-auto sm:max-w-2xl"><DialogHeader><DialogTitle>Edit statuses</DialogTitle></DialogHeader>
    <p className="text-sm text-muted-foreground">Keep at least one <strong>To do</strong> and one <strong>Done</strong> status. Category changes update task completion.</p>
    <div className="space-y-3">{drafts.map((draft, index) => <div key={draft.id} draggable onDragStart={event => event.dataTransfer.setData("text/status-index", String(index))} onDragOver={event => event.preventDefault()} onDrop={event => { event.preventDefault(); move(Number(event.dataTransfer.getData("text/status-index")), index); }} className="grid gap-2 rounded-lg border border-border p-3 sm:grid-cols-[auto_minmax(0,1fr)_130px_130px_auto] sm:items-end">
      <GripVertical className="mx-auto mt-3 size-4 cursor-grab text-muted-foreground" aria-hidden="true" />
      <div><Label htmlFor={`status-name-${draft.id}`}>Name</Label><Input id={`status-name-${draft.id}`} value={draft.name} maxLength={30} onChange={event => patch(draft.id, { name: event.target.value })} /></div>
      <div><Label>Color</Label><Select value={draft.color} onValueChange={color => patch(draft.id, { color })}><SelectTrigger aria-label={`Color for ${draft.name || "status"}`}><SelectValue /></SelectTrigger><SelectContent className="app-theme">{colors.map(color => <SelectItem key={color} value={color} className="capitalize">{color}</SelectItem>)}</SelectContent></Select></div>
      <div><Label>Category</Label><Select value={draft.category} onValueChange={(category: UiStatus["category"]) => patch(draft.id, { category })}><SelectTrigger aria-label={`Category for ${draft.name || "status"}`}><SelectValue /></SelectTrigger><SelectContent className="app-theme"><SelectItem value="todo">To do</SelectItem><SelectItem value="active">Active</SelectItem><SelectItem value="done">Done</SelectItem></SelectContent></Select></div>
      <div className="flex gap-1"><Button type="button" variant="ghost" size="icon" aria-label={`Move ${draft.name || "status"} up`} disabled={index === 0} onClick={() => move(index, index - 1)}><ArrowUp /></Button><Button type="button" variant="ghost" size="icon" aria-label={`Move ${draft.name || "status"} down`} disabled={index === drafts.length - 1} onClick={() => move(index, index + 1)}><ArrowDown /></Button></div>
    </div>)}</div>
    <Button variant="outline" onClick={() => setDrafts(current => [...current, { id: `draft-${crypto.randomUUID()}`, name: "New status", color: "gray", category: "active", position: current.length, fresh: true }])}><Plus />Add status</Button>
    {(minimumIssue || error) && <p role="alert" className="text-sm text-destructive">{error || minimumIssue}</p>}
    <div className="flex justify-end gap-2"><Button variant="ghost" onClick={() => onOpenChange(false)}>Cancel</Button><Button disabled={busy || drafts.some(draft => !draft.name.trim())} onClick={() => void save()}>{busy ? "Saving…" : "Save statuses"}</Button></div>
  </DialogContent></Dialog>;
}
