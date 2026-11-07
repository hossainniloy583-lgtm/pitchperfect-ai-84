import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { getLists, getStatuses, listSpacePeople, messageToTask, setAssignees } from "@/lib/work.functions";
import type { getWorkspace } from "@/lib/workspaces.functions";
import type { ChatMessage } from "@/lib/chat-ui";

function taskId(value: unknown) {
  const record = value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : undefined;
  if (typeof record?.["id"] === "string") return record["id"];
  throw new Error("Task created, but its link was unavailable. Open Tasks to find it.");
}

export function WorkspaceMessageTask({ orgId, workspace, message, onClose, onCreated }: {
  orgId: string; workspace: Awaited<ReturnType<typeof getWorkspace>>; message?: ChatMessage | undefined;
  onClose: () => void; onCreated: (messageId: string, taskId: string) => void;
}) {
  const [spaceId, setSpaceId] = useState("");
  const [listId, setListId] = useState("");
  const [title, setTitle] = useState("");
  const [assignee, setAssignee] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!message) return;
    setSpaceId(current => workspace.spaces.some(space => space.id === current) ? current : workspace.spaces[0]?.id ?? "");
    setListId(""); setAssignee(""); setTitle((message.body.split(/\r?\n/, 1)[0] ?? "").trim().slice(0, 300));
  }, [message?.id, workspace.spaces]);
  const enabled = Boolean(message && spaceId);
  const lists = useQuery({ queryKey: ["work-lists", orgId, spaceId], queryFn: () => getLists({ data: { orgId, spaceId } }), enabled });
  const statuses = useQuery({ queryKey: ["work-statuses", orgId, spaceId], queryFn: () => getStatuses({ data: { orgId, spaceId } }), enabled });
  const people = useQuery({ queryKey: ["work-people", orgId, spaceId], queryFn: () => listSpacePeople({ data: { orgId, spaceId } }), enabled });
  const activeLists = (lists.data ?? []).filter(list => !list.archived_at);
  const effectiveList = activeLists.some(list => list.id === listId) ? listId : activeLists[0]?.id ?? "";
  const statusId = statuses.data?.[0]?.id ?? "";

  async function submit() {
    if (!message || !spaceId || !effectiveList || !statusId || !title.trim()) return;
    setBusy(true);
    try {
      const result = await messageToTask({ data: { orgId, spaceId, messageId: message.id, listId: effectiveList, statusId, title: title.trim() } });
      const id = taskId(result);
      if (assignee) await setAssignees({ data: { taskId: id, userIds: [assignee] } });
      onCreated(message.id, id); toast.success("Task created"); onClose();
    } catch (error) { toast.error(error instanceof Error ? error.message : "Could not create the task."); }
    finally { setBusy(false); }
  }

  return <Dialog open={Boolean(message)} onOpenChange={open => { if (!open) onClose(); }}><DialogContent className="app-theme"><DialogHeader><DialogTitle>Create task from message</DialogTitle></DialogHeader><form className="space-y-4" onSubmit={event => { event.preventDefault(); void submit(); }}>
    <div><Label>Space</Label><Select value={spaceId} onValueChange={value => { setSpaceId(value); setListId(""); setAssignee(""); }}><SelectTrigger aria-label="Task space" className="mt-2"><SelectValue /></SelectTrigger><SelectContent className="app-theme">{workspace.spaces.map(space => <SelectItem key={space.id} value={space.id}>{space.name}</SelectItem>)}</SelectContent></Select></div>
    <div><Label>List</Label><Select value={effectiveList} onValueChange={setListId}><SelectTrigger aria-label="Task destination list" className="mt-2"><SelectValue placeholder="Choose a list" /></SelectTrigger><SelectContent className="app-theme">{activeLists.map(list => <SelectItem key={list.id} value={list.id}>{list.name}</SelectItem>)}</SelectContent></Select></div>
    <div><Label htmlFor="message-task-title">Title</Label><Input id="message-task-title" value={title} maxLength={300} required onChange={event => setTitle(event.target.value)} /></div>
    <div><Label>Assignee</Label><Select value={assignee || "none"} onValueChange={value => setAssignee(value === "none" ? "" : value)}><SelectTrigger aria-label="Task assignee" className="mt-2"><SelectValue /></SelectTrigger><SelectContent className="app-theme"><SelectItem value="none">Unassigned</SelectItem>{(people.data ?? []).filter(person => !person.is_guest).map(person => <SelectItem key={person.id} value={person.id}>{person.name}</SelectItem>)}</SelectContent></Select></div>
    {(lists.error || statuses.error || people.error) && <p role="alert" className="text-sm text-destructive">Task choices could not be loaded. Close and try again.</p>}
    <Button disabled={busy || !title.trim() || !effectiveList || !statusId}>{busy ? "Creating…" : "Create task"}</Button>
  </form></DialogContent></Dialog>;
}
