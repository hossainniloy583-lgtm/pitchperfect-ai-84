import { useEffect, useRef, useState } from "react";
import { KnowledgeReceipt } from "@/components/knowledge-receipt";
import { PersonAvatar } from "@/components/person-avatar";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowDown, ArrowUp, Check, Download, FileText, GripVertical, Paperclip, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { Switch } from "@/components/ui/switch";
import { Badge } from "@/components/ui/badge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { ChatMarkdown } from "@/components/chat-markdown";
import { RoverAuthor, TaskAgentsPicker } from "@/components/workspace-rover";
import { AGENTS, type AgentId } from "@/lib/agents/registry";
import { fileRejection } from "@/lib/chat-ui";
import { mentionIds, type UiStatus } from "@/lib/work-ui";
import {
  addChecklistItem, addComment, archiveTask, attachTaskFile, createTask, deleteComment,
  editComment, getComments, getLists, getStatuses, getTask, getTaskActivity, getTaskFileUrl,
  getTasks, listSpacePeople, removeChecklistItem, removeTaskFile, reorderChecklist,
  setAssignees, setWatchers, toggleChecklistItem, updateTask, uploadTaskFile,
} from "@/lib/work.functions";

export type WorkPerson = Awaited<ReturnType<typeof listSpacePeople>>[number];
type Details = Awaited<ReturnType<typeof getTask>>;
type Priority = "urgent" | "high" | "normal" | "low";
type Patch = {
  title?: string; description?: string; listId?: string; statusId?: string;
  priority?: Priority | null; startDate?: string | null; dueDate?: string | null;
  estimateMinutes?: number | null; clientVisible?: boolean;
};

export function WorkspaceTaskPanel({ taskId, orgId, role, onClose, onOpenTask }: {
  taskId: string | undefined; orgId: string; role: string; onClose: () => void; onOpenTask: (id: string) => void;
}) {
  const client = useQueryClient();
  const [userId, setUserId] = useState("");
  const [description, setDescription] = useState("");
  const [preview, setPreview] = useState(false);
  const [comment, setComment] = useState("");
  const [internal, setInternal] = useState(true);
  const [editing, setEditing] = useState<string>();
  const [editBody, setEditBody] = useState("");
  const [checklistText, setChecklistText] = useState("");
  const [subtaskTitle, setSubtaskTitle] = useState("");
  const [uploadProgress, setUploadProgress] = useState<number>();
  const fileInput = useRef<HTMLInputElement>(null);
  const taskQuery = useQuery({ queryKey: ["work-task", taskId], queryFn: () => getTask({ data: { taskId: taskId! } }), enabled: Boolean(taskId) });
  const task = taskQuery.data;
  const spaceId = task?.space_id;
  const enabled = Boolean(task && spaceId);
  const listsQuery = useQuery({ queryKey: ["work-lists", orgId, spaceId], queryFn: () => getLists({ data: { orgId, spaceId: spaceId! } }), enabled });
  const statusesQuery = useQuery({ queryKey: ["work-statuses", orgId, spaceId], queryFn: () => getStatuses({ data: { orgId, spaceId: spaceId! } }), enabled });
  const peopleQuery = useQuery({ queryKey: ["work-people", orgId, spaceId], queryFn: () => listSpacePeople({ data: { orgId, spaceId: spaceId! } }), enabled });
  const commentsQuery = useQuery({ queryKey: ["work-comments", taskId], queryFn: () => getComments({ data: { taskId: taskId! } }), enabled: Boolean(taskId) });
  const activityQuery = useQuery({ queryKey: ["work-activity", taskId], queryFn: () => getTaskActivity({ data: { taskId: taskId! } }), enabled: Boolean(taskId) });
  const subtasksQuery = useQuery({ queryKey: ["work-subtasks", taskId], queryFn: () => getTasks({ data: { orgId, spaceId: spaceId!, parentId: taskId!, limit: 100 } }), enabled: enabled && !task?.parent_id });
  const people = peopleQuery.data ?? [];
  const statuses: UiStatus[] = (statusesQuery.data ?? []).map(s => ({ ...s, category: s.category as UiStatus["category"] }));
  const canWrite = role !== "guest";
  const canManage = ["owner", "admin", "manager"].includes(role);

  useEffect(() => { void supabase.auth.getSession().then(({ data }) => setUserId(data.session?.user.id ?? "")); }, []);
  useEffect(() => { setDescription(task?.description ?? ""); setPreview(false); setEditing(undefined); }, [task?.id, task?.description]);

  async function refresh() {
    await Promise.all([
      client.invalidateQueries({ queryKey: ["work-task", taskId] }),
      client.invalidateQueries({ queryKey: ["work-tasks"] }),
      client.invalidateQueries({ queryKey: ["work-subtasks", taskId] }),
      client.invalidateQueries({ queryKey: ["work-comments", taskId] }),
      client.invalidateQueries({ queryKey: ["work-activity", taskId] }),
      client.invalidateQueries({ queryKey: ["my-work"] }),
    ]);
  }
  async function run(action: () => Promise<unknown>, success?: string) {
    try { await action(); await refresh(); if (success) toast.success(success); }
    catch (error) { toast.error(error instanceof Error ? error.message : "Could not save the task."); }
  }
  function patch(value: Patch) { if (taskId) void run(() => updateTask({ data: { taskId, ...value } })); }
  function togglePerson(kind: "assignees" | "watchers", id: string, checked: boolean) {
    if (!task) return;
    const current = kind === "assignees" ? task.task_assignees.map(a => a.user_id) : task.task_watchers.map(w => w.user_id);
    const userIds = checked ? [...new Set([...current, id])] : current.filter(value => value !== id);
    void run(() => (kind === "assignees" ? setAssignees : setWatchers)({ data: { taskId: task.id, userIds } }));
  }
  async function upload(file: File) {
    if (!task) return;
    const rejected = fileRejection(file);
    if (rejected) { toast.error(rejected); return; }
    setUploadProgress(0);
    try {
      const ticket = await uploadTaskFile({ data: { taskId: task.id, name: file.name, mime: file.type, size: file.size } });
      await new Promise<void>((resolve, reject) => {
        const xhr = new XMLHttpRequest();
        xhr.open("PUT", ticket.signedUrl);
        xhr.setRequestHeader("Content-Type", file.type);
        xhr.upload.onprogress = event => { if (event.lengthComputable) setUploadProgress(Math.round(event.loaded / event.total * 100)); };
        xhr.onload = () => xhr.status >= 200 && xhr.status < 300 ? resolve() : reject(new Error("Upload failed. Please try again."));
        xhr.onerror = () => reject(new Error("Upload failed. Check your connection."));
        xhr.send(file);
      });
      await attachTaskFile({ data: { taskId: task.id, path: ticket.path } });
      await refresh(); toast.success("File attached");
    } catch (error) { toast.error(error instanceof Error ? error.message : "Could not attach the file."); }
    finally { setUploadProgress(undefined); if (fileInput.current) fileInput.current.value = ""; }
  }
  async function openFile(id: string) {
    try { const result = await getTaskFileUrl({ data: { fileId: id } }); window.open(result.url, "_blank", "noopener,noreferrer"); }
    catch (error) { toast.error(error instanceof Error ? error.message : "File unavailable."); }
  }
  function moveChecklist(index: number, target: number) {
    if (!task) return;
    const items = [...task.task_checklist_items].sort((a, b) => a.position - b.position);
    if (target < 0 || target >= items.length) return;
    const [item] = items.splice(index, 1);
    if (!item) return;
    items.splice(target, 0, item);
    void run(() => reorderChecklist({ data: { taskId: task.id, ids: items.map(entry => entry.id) } }));
  }

  return <Sheet open={Boolean(taskId)} onOpenChange={open => { if (!open) onClose(); }}>
    <SheetContent className="app-theme w-full gap-0 overflow-y-auto p-4 sm:w-[520px] sm:max-w-[520px] sm:p-6" aria-describedby="task-panel-description">
      <SheetHeader className="pr-8 text-left">
        <SheetTitle>{task ? "Task details" : "Loading task"}</SheetTitle>
        <SheetDescription id="task-panel-description">Changes save through your workspace permissions.</SheetDescription>
      </SheetHeader>
      {taskQuery.isPending && <p className="py-12 text-sm text-muted-foreground">Loading task…</p>}
      {taskQuery.error && <p role="alert" className="py-8 text-sm text-destructive">This task could not be opened. <Button variant="link" onClick={() => taskQuery.refetch()}>Retry</Button></p>}
      {task && <div className="mt-5 space-y-7 pb-12">
        <div>
          <Label htmlFor="task-title">Title</Label>
          {canWrite ? <Input id="task-title" key={`${task.id}-${task.title}`} defaultValue={task.title} maxLength={300} className="mt-2 text-lg font-semibold" onBlur={event => { const title = event.target.value.trim(); if (title && title !== task.title) patch({ title }); }} /> : <h2 className="mt-2 break-words text-lg font-semibold">{task.title}</h2>}
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div><Label>Status</Label><Select value={task.status_id} disabled={!canWrite} onValueChange={statusId => patch({ statusId })}><SelectTrigger aria-label="Task status" className="mt-2"><SelectValue /></SelectTrigger><SelectContent className="app-theme">{statuses.map(status => <SelectItem key={status.id} value={status.id}>{status.name}</SelectItem>)}</SelectContent></Select></div>
          <div><Label>Priority</Label><Select value={task.priority ?? "none"} disabled={!canWrite} onValueChange={value => patch({ priority: value === "none" ? null : value as Priority })}><SelectTrigger aria-label="Task priority" className="mt-2"><SelectValue /></SelectTrigger><SelectContent className="app-theme"><SelectItem value="none">No priority</SelectItem>{(["urgent", "high", "normal", "low"] as Priority[]).map(priority => <SelectItem key={priority} value={priority} className="capitalize">{priority}</SelectItem>)}</SelectContent></Select></div>
          <div><Label htmlFor="task-start">Start date</Label><Input id="task-start" type="date" disabled={!canWrite} value={task.start_date ?? ""} className="mt-2" onChange={event => patch({ startDate: event.target.value || null })} /></div>
          <div><Label htmlFor="task-due">Due date</Label><Input id="task-due" type="date" disabled={!canWrite} value={task.due_date ?? ""} className="mt-2" onChange={event => patch({ dueDate: event.target.value || null })} /></div>
          <div><Label htmlFor="task-estimate">Estimate (minutes)</Label><Input id="task-estimate" type="number" min={0} step={1} disabled={!canWrite} value={task.estimate_minutes ?? ""} className="mt-2" onChange={event => patch({ estimateMinutes: event.target.value ? Math.max(0, Math.round(Number(event.target.value))) : null })} /></div>
          <div><Label>List</Label><Select value={task.list_id} disabled={!canWrite} onValueChange={listId => patch({ listId })}><SelectTrigger aria-label="Task list" className="mt-2"><SelectValue /></SelectTrigger><SelectContent className="app-theme">{(listsQuery.data ?? []).filter(list => !list.archived_at).map(list => <SelectItem key={list.id} value={list.id}>{list.name}</SelectItem>)}</SelectContent></Select></div>
        </div>

        {canManage ? <div className="flex items-start justify-between gap-4 rounded-md border border-border p-3"><div><Label htmlFor="client-visible">Client visibility</Label><p className="mt-1 text-xs text-muted-foreground">Visible to client guests</p></div><Switch id="client-visible" checked={task.client_visible} onCheckedChange={clientVisible => patch({ clientVisible })} /></div> : task.client_visible ? <Badge variant="secondary">Visible to client guests</Badge> : null}

        <section>
          <div className="mb-2 flex items-center justify-between"><Label htmlFor="task-description">Description</Label><Button type="button" variant="ghost" size="sm" onClick={() => setPreview(value => !value)}>{preview ? "Edit" : "Preview"}</Button></div>
          {preview ? <div className="min-h-28 rounded-md border border-border p-3 text-sm"><ChatMarkdown body={description || "No description."} /></div> : <Textarea id="task-description" value={description} disabled={!canWrite} maxLength={20000} className="min-h-32" placeholder="Add context, links and acceptance criteria…" onChange={event => setDescription(event.target.value)} onBlur={() => { if (description !== task.description) patch({ description }); }} />}
        </section>

        {canWrite && <>
          <PeoplePicker label="Assignees" people={people.filter(person => !person.is_guest)} selected={task.task_assignees.map(a => a.user_id)} onToggle={(id, checked) => togglePerson("assignees", id, checked)} />
          <PeoplePicker label="Watchers" people={people} selected={task.task_watchers.map(w => w.user_id)} onToggle={(id, checked) => togglePerson("watchers", id, checked)} />
          <TaskAgentsPicker taskId={task.id} role={role} userId={userId} statusName={id => statuses.find(s => s.id === id)?.name ?? "Done"} names={Object.fromEntries(people.map(p => [p.id, p.name]))} />
        </>}

        {!task.parent_id && <section>
          <h3 className="mb-3 text-sm font-semibold">Subtasks</h3>
          <div className="space-y-2">{(subtasksQuery.data?.rows ?? []).map(subtask => <button type="button" key={subtask.id} className="flex w-full items-center gap-2 rounded-md border border-border p-2 text-left text-sm hover:bg-accent" onClick={() => onOpenTask(subtask.id)}><span className="min-w-0 flex-1 truncate">{subtask.title}</span><span className="text-xs text-muted-foreground">{statuses.find(s => s.id === subtask.status_id)?.name}</span></button>)}</div>
          {canWrite && <form className="mt-2 flex gap-2" onSubmit={event => { event.preventDefault(); const title = subtaskTitle.trim(); if (!title) return; void run(() => createTask({ data: { orgId, spaceId: task.space_id, listId: task.list_id, statusId: task.status_id, parentId: task.id, title } }), "Subtask added"); setSubtaskTitle(""); }}><Input aria-label="New subtask" placeholder="Add a subtask" value={subtaskTitle} maxLength={300} onChange={event => setSubtaskTitle(event.target.value)} /><Button size="icon" aria-label="Add subtask" disabled={!subtaskTitle.trim()}><Plus /></Button></form>}
        </section>}

        <section>
          <h3 className="mb-3 text-sm font-semibold">Checklist</h3>
          <div className="space-y-1">{[...task.task_checklist_items].sort((a, b) => a.position - b.position).map((item, index, items) => <div key={item.id} draggable={canWrite} onDragStart={event => event.dataTransfer.setData("text/checklist-index", String(index))} onDragOver={event => { if (canWrite) event.preventDefault(); }} onDrop={event => { event.preventDefault(); const from = Number(event.dataTransfer.getData("text/checklist-index")); if (Number.isInteger(from)) moveChecklist(from, index); }} className="flex items-center gap-1 rounded-md px-1 py-1 hover:bg-accent/50">
            {canWrite && <GripVertical className="size-4 shrink-0 cursor-grab text-muted-foreground" aria-hidden="true" />}<Checkbox id={`check-${item.id}`} checked={item.done} disabled={!canWrite} onCheckedChange={checked => void run(() => toggleChecklistItem({ data: { itemId: item.id, done: checked === true } }))} /><label htmlFor={`check-${item.id}`} className={`min-w-0 flex-1 break-words px-2 text-sm ${item.done ? "line-through text-muted-foreground" : ""}`}>{item.text}</label>
            {canWrite && <><Button variant="ghost" size="icon" className="size-7" aria-label={`Move ${item.text} up`} disabled={index === 0} onClick={() => moveChecklist(index, index - 1)}><ArrowUp /></Button><Button variant="ghost" size="icon" className="size-7" aria-label={`Move ${item.text} down`} disabled={index === items.length - 1} onClick={() => moveChecklist(index, index + 1)}><ArrowDown /></Button><Button variant="ghost" size="icon" className="size-7" aria-label={`Remove ${item.text}`} onClick={() => void run(() => removeChecklistItem({ data: { itemId: item.id } }))}><Trash2 /></Button></>}
          </div>)}</div>
          {canWrite && <form className="mt-2 flex gap-2" onSubmit={event => { event.preventDefault(); const text = checklistText.trim(); if (!text) return; void run(() => addChecklistItem({ data: { taskId: task.id, text } })); setChecklistText(""); }}><Input aria-label="New checklist item" value={checklistText} maxLength={300} placeholder="Add a checklist item" onChange={event => setChecklistText(event.target.value)} /><Button size="icon" aria-label="Add checklist item" disabled={!checklistText.trim()}><Plus /></Button></form>}
        </section>

        <section>
          <div className="mb-3 flex items-center justify-between"><h3 className="text-sm font-semibold">Attachments</h3>{canWrite && <><input ref={fileInput} type="file" className="hidden" aria-label="Task attachment" onChange={event => { const file = event.target.files?.[0]; if (file) void upload(file); }} /><Button variant="outline" size="sm" disabled={uploadProgress !== undefined} onClick={() => fileInput.current?.click()}><Paperclip />Attach</Button></>}</div>
          {uploadProgress !== undefined && <div role="status" className="mb-2 text-xs text-muted-foreground">Uploading… {uploadProgress}%<progress className="mt-1 w-full" max={100} value={uploadProgress} aria-label="Attachment upload progress" /></div>}
          <div className="space-y-2">{task.task_attachments.map(file => <div key={file.id} className="flex items-center gap-2 rounded-md border border-border p-2"><FileText className="size-4 shrink-0 text-muted-foreground" /><div className="min-w-0 flex-1"><p className="truncate text-sm">{file.name}</p><p className="text-xs text-muted-foreground">{(file.size / 1024).toFixed(1)} KB</p></div><Button variant="ghost" size="icon" aria-label={`Open ${file.name}`} onClick={() => void openFile(file.id)}><Download /></Button>{canWrite && <Button variant="ghost" size="icon" aria-label={`Remove ${file.name}`} onClick={() => void run(() => removeTaskFile({ data: { fileId: file.id } }))}><Trash2 /></Button>}</div>)}</div>
        </section>

        <section>
          <h3 className="mb-3 text-sm font-semibold">Comments</h3>
          <div className="space-y-4">{(commentsQuery.data ?? []).map(item => <article key={item.id} className="border-b border-border pb-4"><div className="mb-2 flex flex-wrap items-center gap-2">{item.agent_id ? <RoverAuthor name={AGENTS[item.agent_id as AgentId]?.name ?? "Agent"} compact /> : <><PersonAvatar name={people.find(person => person.id === item.author_id)?.name ?? "Teammate"} url={people.find(person => person.id === item.author_id)?.avatar} size="xs" /><span className="text-sm font-medium">{people.find(person => person.id === item.author_id)?.name ?? "Teammate"}</span></>}{item.internal && <Badge variant="secondary">Internal</Badge>}<time className="text-xs text-muted-foreground">{new Date(item.created_at).toLocaleString()}</time></div>
            {item.deleted_at ? <p className="text-sm italic text-muted-foreground">Comment deleted</p> : editing === item.id ? <form onSubmit={event => { event.preventDefault(); void run(() => editComment({ data: { commentId: item.id, body: editBody, mentions: mentionIds(editBody, people) } }), "Comment updated"); setEditing(undefined); }}><Textarea aria-label="Edit comment" value={editBody} maxLength={8000} onChange={event => setEditBody(event.target.value)} /><div className="mt-2 flex gap-2"><Button size="sm">Save</Button><Button type="button" size="sm" variant="ghost" onClick={() => setEditing(undefined)}>Cancel</Button></div></form> : <div className="text-sm"><ChatMarkdown body={item.body} /></div>}
            {!item.deleted_at && item.agent_id && item.used_knowledge?.length ? <KnowledgeReceipt ids={item.used_knowledge} className="mt-2" /> : null}
            {!item.deleted_at && !item.agent_id && item.author_id === userId && <div className="mt-1 flex gap-1"><Button variant="ghost" size="sm" onClick={() => { setEditing(item.id); setEditBody(item.body); }}>Edit</Button><Button variant="ghost" size="sm" onClick={() => void run(() => deleteComment({ data: { commentId: item.id } }))}>Delete</Button></div>}
          </article>)}</div>
          <form className="mt-4 space-y-2" onSubmit={event => { event.preventDefault(); const body = comment.trim(); if (!body || !task) return; void run(() => addComment({ data: { taskId: task.id, body, mentions: mentionIds(body, people), internal: role === "guest" ? false : internal } }), "Comment added"); setComment(""); }}><Textarea aria-label="New comment" placeholder="Write a comment. Use @Name to mention someone." value={comment} maxLength={8000} onChange={event => setComment(event.target.value)} />{role !== "guest" && <label className="flex items-center gap-2 text-xs text-muted-foreground"><Checkbox checked={internal} onCheckedChange={checked => setInternal(checked === true)} />Internal comment</label>}<Button size="sm" disabled={!comment.trim()}>Add comment</Button></form>
        </section>

        <section><h3 className="mb-3 text-sm font-semibold">Activity</h3><ol className="space-y-3">{(activityQuery.data ?? []).map(item => <li key={item.id} className="border-l-2 border-border pl-3"><p className="text-sm">{activityText(item, statuses)}</p><time className="text-xs text-muted-foreground">{new Date(item.created_at).toLocaleString()}</time></li>)}</ol></section>
        {canWrite && <Button variant="outline" className="text-destructive" onClick={() => { if (window.confirm("Archive this task?")) void run(() => archiveTask({ data: { taskId: task.id } }), "Task archived").then(onClose); }}>Archive task</Button>}
      </div>}
    </SheetContent>
  </Sheet>;
}

function PeoplePicker({ label, people, selected, onToggle }: { label: string; people: WorkPerson[]; selected: string[]; onToggle: (id: string, checked: boolean) => void }) {
  return <section><h3 className="mb-2 text-sm font-semibold">{label}</h3><details className="rounded-md border border-border p-3"><summary className="cursor-pointer text-sm text-muted-foreground">{selected.length ? `${selected.length} selected` : `Choose ${label.toLowerCase()}`}</summary><div className="mt-3 grid gap-2 sm:grid-cols-2">{people.map(person => <label key={person.id} className="flex min-w-0 items-center gap-2 text-sm"><Checkbox checked={selected.includes(person.id)} onCheckedChange={checked => onToggle(person.id, checked === true)} /><PersonAvatar name={person.name} url={person.avatar} size="xs" /><span className="min-w-0 flex-1 truncate">{person.name}</span>{selected.includes(person.id) && <Check className="size-3 text-primary" />}</label>)}</div></details></section>;
}

function activityText(item: { kind: string; from: unknown; to: unknown }, statuses: UiStatus[]) {
  const status = (value: unknown) => statuses.find(s => s.id === value)?.name ?? "another status";
  const value = (v: unknown) => (v === null || v === undefined || v === "" ? "none" : String(v));
  switch (item.kind) {
    case "status_id": return `Status changed from ${status(item.from)} to ${status(item.to)}`;
    case "due_date": return `Due date changed from ${value(item.from)} to ${value(item.to)}`;
    case "priority": return `Priority changed from ${value(item.from)} to ${value(item.to)}`;
    case "assignee": return "Assignees updated";
    case "client_visible": return item.to === true ? "Made visible to client guests" : "Hidden from client guests";
    case "rover_created": return "Created by Rover from chat";
    case "agent_assigned": return `${agentName(item.to)} assigned`;
    case "agent_unassigned": return `${agentName(item.to)} unassigned`;
    case "agent_comment": return `${agentName(item.to)} commented`;
    case "agent_checklist": return `${agentName(item.to)} ticked a checklist item`;
    case "agent_status": return `${agentName(item.to)} changed the status`;
    case "agent_done_approved": return `Approved ${agentName(item.to)}'s move to done`;
    case "agent_done_rejected": return `Declined ${agentName(item.to)}'s move to done`;
    default: { const label = item.kind.replaceAll("_", " "); return label.charAt(0).toUpperCase() + label.slice(1); }
  }
}

function agentName(to: unknown) {
  const id = to && typeof to === "object" && "agent" in to ? String((to as { agent: unknown }).agent) : "";
  return AGENTS[id as AgentId]?.name ?? (id === "rover" ? "Rover" : "An agent");
}
