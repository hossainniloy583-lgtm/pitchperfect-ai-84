import { useMemo, useState } from "react";
import { format, formatDistanceToNow } from "date-fns";
import { Clock3 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

type Activity = { id: string; created_at: string; kind: string; channel: string | null; due_at: string | null };
type Note = { id: string; created_at: string; content: string };
type Dated = { id: string; created_at: string };
type Props = {
  prospectId: string; createdAt: string; activities: Activity[]; notes: Note[]; outreach: (Dated & { channel: string })[];
  analyses: Dated[]; onLog: (kind: "reply" | "meeting") => Promise<void>; onAddNote: (content: string) => Promise<void>; onDeleteNote: (id: string) => Promise<void>;
};

export function ProspectTimeline({ prospectId, createdAt, activities, notes, outreach, analyses, onLog, onAddNote, onDeleteNote }: Props) {
  const [filter, setFilter] = useState("all");
  const [note, setNote] = useState("");
  const items = useMemo(() => [
    ...activities.map((a) => ({ id: `activity-${a.id}`, type: "activity", date: a.created_at, label: a.kind === "sent" ? `${a.channel || "Message"} marked as sent` : a.kind === "follow_up" ? `Follow-up scheduled${a.due_at ? ` · ${format(new Date(a.due_at), "d MMM yyyy")}` : ""}` : a.kind === "reply" ? "Reply received" : a.kind === "meeting" ? "Meeting booked" : a.kind === "assignment" ? "Assignee updated" : "Stage updated" })),
    ...notes.map((n) => ({ id: `note-${n.id}`, type: "note", date: n.created_at, label: n.content, noteId: n.id })),
    ...outreach.map((m) => ({ id: `draft-${m.id}`, type: "draft", date: m.created_at, label: `${m.channel} draft generated or edited` })),
    ...analyses.map((a) => ({ id: `research-${a.id}`, type: "research", date: a.created_at, label: "Website analysis completed" })),
    { id: `created-${prospectId}`, type: "activity", date: createdAt, label: "Prospect added" },
  ].sort((a, b) => b.date.localeCompare(a.date)), [activities, notes, outreach, analyses, prospectId, createdAt]);
  const visible = items.filter((item) => filter === "all" || item.type === filter);

  return <section className="mt-6 border-t border-border pt-5">
    <div className="flex flex-wrap items-center justify-between gap-3"><h2 className="font-semibold">Timeline</h2><div className="flex flex-wrap gap-2"><Button variant="outline" size="sm" onClick={() => onLog("reply")}>Log reply</Button><Button variant="outline" size="sm" onClick={() => onLog("meeting")}>Log meeting</Button><Select value={filter} onValueChange={setFilter}><SelectTrigger aria-label="Filter timeline" className="w-36"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="all">All events</SelectItem><SelectItem value="activity">Activities</SelectItem><SelectItem value="note">Notes</SelectItem><SelectItem value="draft">Drafts</SelectItem><SelectItem value="research">Research</SelectItem></SelectContent></Select></div></div>
    <div className="mt-4 flex flex-col gap-2 sm:flex-row print:hidden"><Textarea aria-label="New note" placeholder="Add a private note about this prospect." className="min-h-11" value={note} onChange={(event) => setNote(event.target.value)} /><Button className="h-11 shrink-0" disabled={!note.trim()} onClick={async () => { await onAddNote(note); setNote(""); }}>Add note</Button></div>
    <ul className="mt-5 space-y-3 text-sm">{visible.map((item) => <li key={item.id} className="flex gap-3 border-l-2 border-border pl-3"><Clock3 className="mt-0.5 size-4 shrink-0 text-muted-foreground" /><div className="min-w-0 flex-1"><p className={item.type === "note" ? "whitespace-pre-wrap" : "font-medium"}>{item.type === "note" ? `Note: ${item.label}` : item.label}</p><div className="mt-1 flex items-center justify-between gap-2"><span className="text-xs text-muted-foreground">{formatDistanceToNow(new Date(item.date), { addSuffix: true })}</span>{item.type === "note" && "noteId" in item && <Button variant="ghost" size="sm" className="h-7 text-xs" onClick={() => onDeleteNote(String(item.noteId))}>Delete</Button>}</div></div></li>)}{visible.length === 0 && <li className="text-muted-foreground">No events in this filter.</li>}</ul>
  </section>;
}
