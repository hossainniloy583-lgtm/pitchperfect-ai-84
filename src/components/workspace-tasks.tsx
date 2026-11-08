import { useEffect, useMemo, useRef, useState } from "react";
import { useInfiniteQuery, useQueries, useQuery, useQueryClient } from "@tanstack/react-query";
import { Archive, ArrowLeft, FileText, CalendarDays, Check, CheckCircle2, ChevronDown, Flag, LayoutList, MoreHorizontal, Plus, Settings2, SquareKanban, UserRound } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { subscribeChatChanges } from "@/lib/chat-realtime";
import { firstDoneStatus, groupByStatus, isOverdue, optimisticDueDate, optimisticMove, parseFilters, positionAt, serializeFilters, userTimezone, type TaskFilters, type TaskView, type UiStatus } from "@/lib/work-ui";
import { WORK_GROUPS } from "@/lib/work";
import { archiveList, createList, createTask, getLists, getStatuses, getTasks, listSpacePeople, moveTask, myWork, renameList, updateTask, type TaskRow } from "@/lib/work.functions";
import { WorkspaceCalendar } from "./workspace-calendar";
import { WorkspaceStatusEditor } from "./workspace-status-editor";
import type { getWorkspace, listWorkspaceOrgs } from "@/lib/workspaces.functions";
import { WorkspaceTaskPanel } from "./workspace-task-panel";

type Cursor = { position: number; id: string } | undefined;
type Props = {
  orgId: string; orgs: Awaited<ReturnType<typeof listWorkspaceOrgs>>;
  workspace: Awaited<ReturnType<typeof getWorkspace>>; spaceId?: string | undefined; mode: "space" | "mine";
  onOrg: (id: string) => unknown; onSpace: (id: string) => unknown; onMode: (mode: "space" | "mine") => unknown; onChat: () => unknown; onDocs?: (spaceId: string) => unknown;
};
type ListDialog = "create" | "rename" | null;

export function WorkspaceTasks({ orgId, orgs, workspace, spaceId, mode, onOrg, onSpace, onMode, onChat, onDocs }: Props) {
  const client = useQueryClient();
  const space = workspace.spaces.find(item => item.id === spaceId) ?? workspace.spaces[0];
  const activeSpaceId = mode === "space" ? space?.id : undefined;
  const [view, setView] = useState<TaskView>("list");
  const [filters, setFilters] = useState<TaskFilters>({});
  const [listId, setListId] = useState<string>();
  const [loadedSpace, setLoadedSpace] = useState<string>();
  const [selectedTask, setSelectedTask] = useState<string>();
  const [quick, setQuick] = useState<Record<string, string>>({});
  const [listDialog, setListDialog] = useState<ListDialog>(null);
  const [statusEditor, setStatusEditor] = useState(false);
  const [listName, setListName] = useState("");
  const [rows, setRows] = useState<TaskRow[]>([]);
  const quickFocus = useRef(0);
  const canWrite = workspace.role !== "guest";
  const canManage = ["owner", "admin", "manager"].includes(workspace.role);
  const scope = activeSpaceId ? { orgId, spaceId: activeSpaceId } : undefined;
  const listsQuery = useQuery({ queryKey: ["work-lists", orgId, activeSpaceId], queryFn: () => getLists({ data: scope! }), enabled: Boolean(scope) });
  const statusesQuery = useQuery({ queryKey: ["work-statuses", orgId, activeSpaceId], queryFn: () => getStatuses({ data: scope! }), enabled: Boolean(scope) });
  const peopleQuery = useQuery({ queryKey: ["work-people", orgId, activeSpaceId], queryFn: () => listSpacePeople({ data: scope! }), enabled: Boolean(scope) });
  const lists = (listsQuery.data ?? []).filter(list => !list.archived_at);
  const statuses: UiStatus[] = (statusesQuery.data ?? []).map(status => ({ ...status, category: status.category as UiStatus["category"] }));
  const people = peopleQuery.data ?? [];
  const selectedListId = lists.some(list => list.id === listId) ? listId : lists[0]?.id;
  const tasksQuery = useInfiniteQuery({
    queryKey: ["work-tasks", orgId, activeSpaceId, selectedListId, filters], enabled: Boolean(scope && selectedListId), initialPageParam: undefined as Cursor,
    queryFn: ({ pageParam }) => getTasks({ data: { ...scope!, listId: selectedListId!, parentId: null, ...filters, cursor: pageParam, limit: 100 } }),
    getNextPageParam: page => page.nextCursor ?? undefined,
  });
  const serverRows = useMemo(() => [...new Map((tasksQuery.data?.pages.flatMap(page => page.rows) ?? []).map(task => [task.id, task])).values()], [tasksQuery.data]);
  useEffect(() => setRows(serverRows), [serverRows]);
  const groups = groupByStatus(rows, statuses);
  const total = rows.length;

  useEffect(() => {
    if (!activeSpaceId || loadedSpace === activeSpaceId) return;
    let saved: ReturnType<typeof parseFilters> = { view: "list", filters: {} };
    try { saved = parseFilters(localStorage.getItem(`rover-work-${activeSpaceId}`)); } catch { /* Storage can be unavailable. */ }
    setView(saved.view); setFilters(saved.filters); setListId(saved.listId); setLoadedSpace(activeSpaceId); setSelectedTask(undefined); setQuick({});
  }, [activeSpaceId, loadedSpace]);
  useEffect(() => {
    if (!activeSpaceId || loadedSpace !== activeSpaceId) return;
    try { localStorage.setItem(`rover-work-${activeSpaceId}`, serializeFilters(view, filters, selectedListId)); } catch { /* Keep working without persistence. */ }
  }, [activeSpaceId, loadedSpace, view, filters, selectedListId]);
  useEffect(() => {
    let disposed = false; let stop: (() => unknown) | undefined;
    void subscribeChatChanges(() => {}, notice => {
      if (notice.spaceId && activeSpaceId && notice.spaceId !== activeSpaceId && mode === "space") return;
      void client.invalidateQueries({ queryKey: ["work-tasks"] });
      void client.invalidateQueries({ queryKey: ["my-work"] });
      if (notice.taskId) {
        void client.invalidateQueries({ queryKey: ["work-task", notice.taskId] });
        void client.invalidateQueries({ queryKey: ["work-comments", notice.taskId] });
        void client.invalidateQueries({ queryKey: ["work-activity", notice.taskId] });
      }
    }).then(cleanup => { if (disposed) cleanup(); else stop = cleanup; }).catch(() => toast.error("Live task updates unavailable. Changes will appear after refresh."));
    return () => { disposed = true; stop?.(); };
  }, [client, activeSpaceId, mode]);
  useEffect(() => {
    function keys(event: KeyboardEvent) {
      const target = event.target as HTMLElement | null;
      const typing = target?.matches("input,textarea,select,[contenteditable=true]");
      if (event.key === "Escape") setSelectedTask(undefined);
      if (!typing && !event.metaKey && !event.ctrlKey && event.key.toLowerCase() === "n" && canWrite && statuses[0]) {
        event.preventDefault(); focusNewTask();
      }
    }
    window.addEventListener("keydown", keys); return () => window.removeEventListener("keydown", keys);
  }, [canWrite, statuses, view]);

  function changeFilter<K extends keyof TaskFilters>(key: K, value: TaskFilters[K] | undefined) {
    setFilters(current => {
      const next = { ...current };
      if (value === undefined) delete next[key]; else next[key] = value;
      return next;
    });
  }
  function focusNewTask() {
    const first = statuses[0]; if (!first) return;
    quickFocus.current += 1;
    const targetView = view === "board" ? "board" : "list";
    if (view === "calendar") setView("list");
    window.setTimeout(() => document.getElementById(`${targetView === "board" ? "quick-add-board" : "quick-add"}-${first.id}`)?.focus(), 0);
  }
  async function invalidate() {
    await Promise.all([client.invalidateQueries({ queryKey: ["work-tasks"] }), client.invalidateQueries({ queryKey: ["my-work"] }), client.invalidateQueries({ queryKey: ["work-lists", orgId, activeSpaceId] })]);
  }
  async function run(action: () => Promise<unknown>, success?: string) {
    try { await action(); await invalidate(); if (success) toast.success(success); return true; }
    catch (error) { toast.error(error instanceof Error ? error.message : "Could not save. Please try again."); return false; }
  }
  async function addTask(statusId: string) {
    if (!scope || !selectedListId) return;
    const title = (quick[statusId] ?? "").trim(); if (!title) return;
    const siblings = rows.filter(row => row.status_id === statusId);
    const ok = await run(() => createTask({ data: { ...scope, listId: selectedListId, statusId, title, position: positionAt(siblings, siblings.length) } }), "Task created");
    if (ok) setQuick(current => ({ ...current, [statusId]: "" }));
  }
  async function move(taskId: string, statusId: string, index: number) {
    const task = rows.find(row => row.id === taskId); if (!task) return;
    const siblings = rows.filter(row => row.status_id === statusId && row.id !== taskId).sort((a, b) => a.position - b.position || a.id.localeCompare(b.id));
    const position = positionAt(siblings, index);
    const result = optimisticMove(rows, taskId, statusId, position); setRows(result.next);
    try { await moveTask({ data: { taskId, listId: task.list_id, statusId, position } }); await invalidate(); }
    catch (error) { setRows(result.rollback()); toast.error(error instanceof Error ? error.message : "Move failed. The card was restored."); }
  }
  async function changeDueDate(taskId: string, dueDate: string) {
    const result = optimisticDueDate(rows, taskId, dueDate); setRows(result.next);
    try { await updateTask({ data: { taskId, dueDate } }); await invalidate(); toast.success("Due date updated"); }
    catch (error) { setRows(result.rollback()); toast.error(error instanceof Error ? error.message : "Date update failed. The task was restored."); }
  }
  function drop(event: React.DragEvent, statusId: string, index: number) {
    event.preventDefault(); if (!canWrite) return;
    const taskId = event.dataTransfer.getData("text/task-id"); if (taskId) void move(taskId, statusId, index);
  }
  function quickInput(statusId: string, id = `quick-add-${statusId}`) {
    return <form className="flex gap-2" onSubmit={event => { event.preventDefault(); void addTask(statusId); }}><Input id={id} aria-label={`Quick add task to ${statuses.find(status => status.id === statusId)?.name ?? "status"}`} placeholder="Task title" maxLength={300} value={quick[statusId] ?? ""} onChange={event => setQuick(current => ({ ...current, [statusId]: event.target.value }))} onKeyDown={event => { if (event.key === "Enter" && !event.nativeEvent.isComposing) { event.preventDefault(); void addTask(statusId); } }} /><Button size="icon" variant="ghost" aria-label="Create task" disabled={!(quick[statusId] ?? "").trim()}><Plus /></Button></form>;
  }

  return <div className="overflow-hidden rounded-lg border border-border bg-card">
    <div className="flex min-h-[calc(100dvh-190px)] flex-col lg:flex-row">
      <aside aria-label="Task navigation" className="shrink-0 border-b border-border p-4 lg:w-60 lg:border-r lg:border-b-0">
        <Select value={orgId} onValueChange={onOrg}><SelectTrigger aria-label="Task organization"><SelectValue /></SelectTrigger><SelectContent className="app-theme">{orgs.map(org => <SelectItem key={org.id} value={org.id}>{org.name}</SelectItem>)}</SelectContent></Select>
        <Button variant="ghost" className="mt-4 w-full justify-start text-muted-foreground" onClick={onChat}><ArrowLeft />Back to chat</Button>
        <Button variant={mode === "mine" ? "secondary" : "ghost"} className="mt-2 w-full justify-start" onClick={() => onMode("mine")}><CheckCircle2 />My Work</Button>
        <h2 className="shell-label mb-2 mt-6 text-muted-foreground">Space tasks</h2>
        <div className="flex gap-1 overflow-x-auto pb-1 lg:block lg:space-y-1 lg:overflow-visible">{workspace.spaces.map(item => <Button key={item.id} variant={mode === "space" && item.id === space?.id ? "secondary" : "ghost"} className="shrink-0 justify-start lg:w-full" onClick={() => onSpace(item.id)}><LayoutList /><span className="truncate">{item.name}</span></Button>)}</div>
      </aside>
      <section aria-label="Tasks" className="min-w-0 flex-1 p-3 sm:p-5">
        {mode === "mine" ? <MyWork orgId={orgId} workspace={workspace} onOpen={setSelectedTask} /> : !space ? <div className="py-20 text-center"><h2 className="font-semibold">No spaces available</h2><p className="mt-2 text-sm text-muted-foreground">Ask a workspace manager to assign you a space.</p></div> : <>
          <header className="space-y-4 border-b border-border pb-4">
            <div className="flex flex-wrap items-center gap-2"><div className="min-w-0 flex-1"><h2 className="truncate text-xl font-semibold">{space.name}</h2><p className="text-sm text-muted-foreground">{total} task{total === 1 ? "" : "s"}{tasksQuery.hasNextPage ? " loaded" : ""}</p></div>{onDocs && <Button variant="ghost" onClick={() => onDocs(space.id)}><FileText />Docs</Button>}{canWrite && <Button disabled={!statuses.length || !selectedListId} onClick={focusNewTask}><Plus />New task</Button>}</div>
            <div className="flex flex-wrap items-center gap-2">
              <Select value={selectedListId ?? ""} onValueChange={setListId}><SelectTrigger aria-label="Task list" className="w-44"><SelectValue placeholder="Choose a list" /></SelectTrigger><SelectContent className="app-theme">{lists.map(list => <SelectItem key={list.id} value={list.id}>{list.name}</SelectItem>)}</SelectContent></Select>
              {canWrite && <DropdownMenu><DropdownMenuTrigger asChild><Button variant="outline" size="icon" aria-label="List actions"><MoreHorizontal /></Button></DropdownMenuTrigger><DropdownMenuContent className="app-theme"><DropdownMenuItem onSelect={() => { setListName(""); setListDialog("create"); }}><Plus />Create list</DropdownMenuItem><DropdownMenuItem disabled={!selectedListId} onSelect={() => { setListName(lists.find(list => list.id === selectedListId)?.name ?? ""); setListDialog("rename"); }}>Rename list</DropdownMenuItem>{canManage && <DropdownMenuItem disabled={lists.length < 2 || !selectedListId} onSelect={() => { if (selectedListId && window.confirm("Archive this list? Its tasks will no longer appear here.")) void run(() => archiveList({ data: { listId: selectedListId } }), "List archived").then(() => setListId(undefined)); }}><Archive />Archive list</DropdownMenuItem>}</DropdownMenuContent></DropdownMenu>}
              <Tabs value={view} onValueChange={value => setView(value as TaskView)}><TabsList><TabsTrigger value="list"><LayoutList />List</TabsTrigger><TabsTrigger value="board"><SquareKanban />Board</TabsTrigger><TabsTrigger value="calendar"><CalendarDays />Calendar</TabsTrigger></TabsList></Tabs>
              {canManage && <Button variant="outline" size="sm" onClick={() => setStatusEditor(true)}><Settings2 />Statuses</Button>}
            </div>
            <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-6">
              <Select value={filters.statusId ?? "all"} onValueChange={value => changeFilter("statusId", value === "all" ? undefined : value)}><SelectTrigger aria-label="Filter by status"><SelectValue placeholder="All statuses" /></SelectTrigger><SelectContent className="app-theme"><SelectItem value="all">All statuses</SelectItem>{statuses.map(status => <SelectItem key={status.id} value={status.id}>{status.name}</SelectItem>)}</SelectContent></Select>
              <Select value={filters.assigneeId ?? "all"} onValueChange={value => changeFilter("assigneeId", value === "all" ? undefined : value)}><SelectTrigger aria-label="Filter by assignee"><SelectValue placeholder="All assignees" /></SelectTrigger><SelectContent className="app-theme"><SelectItem value="all">All assignees</SelectItem>{people.filter(person => !person.is_guest).map(person => <SelectItem key={person.id} value={person.id}>{person.name}</SelectItem>)}</SelectContent></Select>
              <Select value={filters.priority ?? "all"} onValueChange={value => changeFilter("priority", value === "all" ? undefined : value as NonNullable<TaskFilters["priority"]>)}><SelectTrigger aria-label="Filter by priority"><SelectValue placeholder="All priorities" /></SelectTrigger><SelectContent className="app-theme"><SelectItem value="all">All priorities</SelectItem>{["urgent", "high", "normal", "low"].map(priority => <SelectItem key={priority} value={priority} className="capitalize">{priority}</SelectItem>)}</SelectContent></Select>
              <Input aria-label="Due from" type="date" value={filters.dueFrom ?? ""} onChange={event => changeFilter("dueFrom", event.target.value || undefined)} />
              <Input aria-label="Due to" type="date" value={filters.dueTo ?? ""} onChange={event => changeFilter("dueTo", event.target.value || undefined)} />
              <Input aria-label="Search tasks" placeholder="Search titles" maxLength={100} value={filters.search ?? ""} onChange={event => changeFilter("search", event.target.value || undefined)} />
            </div>
          </header>
          {tasksQuery.isPending && <p className="py-16 text-center text-sm text-muted-foreground">Loading tasks…</p>}
          {tasksQuery.error && <p role="alert" className="py-10 text-center text-sm text-destructive">Tasks could not be loaded. <Button variant="link" onClick={() => tasksQuery.refetch()}>Retry</Button></p>}
          {!tasksQuery.isPending && !tasksQuery.error && selectedListId && (view === "list" ? <div className="divide-y divide-border">{groups.map(group => <section key={group.status.id} className="py-4"><div className="mb-2 flex items-center gap-2"><StatusDot status={group.status} /><h3 className="text-sm font-semibold">{group.status.name}</h3><span className="text-xs text-muted-foreground">{group.tasks.length}</span></div><div>{group.tasks.map(task => <TaskRowView key={task.id} task={task} people={people} onOpen={() => setSelectedTask(task.id)} />)}</div>{canWrite && <div className="mt-2 max-w-xl">{quickInput(group.status.id)}</div>}</section>)}</div> : view === "board" ? <div className="mt-4 flex snap-x gap-3 overflow-x-auto pb-4">{groups.map(group => <section key={group.status.id} className="w-72 shrink-0 snap-start rounded-lg bg-muted/60 p-3" onDragOver={event => { if (canWrite) event.preventDefault(); }} onDrop={event => drop(event, group.status.id, group.tasks.length)}><div className="mb-3 flex items-center gap-2"><StatusDot status={group.status} /><h3 className="text-sm font-semibold">{group.status.name}</h3><span className="text-xs text-muted-foreground">{group.tasks.length}</span></div>{canWrite && <div className="mb-3">{quickInput(group.status.id, `quick-add-board-${group.status.id}`)}</div>}<div className="space-y-2">{group.tasks.map((task, index) => <TaskCard key={task.id} task={task} people={people} statuses={statuses} canWrite={canWrite} onOpen={() => setSelectedTask(task.id)} onMove={(statusId) => void move(task.id, statusId, rows.filter(row => row.status_id === statusId).length)} onDragStart={event => event.dataTransfer.setData("text/task-id", task.id)} onDrop={event => { event.stopPropagation(); drop(event, group.status.id, index); }} />)}</div></section>)}</div> : <WorkspaceCalendar rows={rows} statuses={statuses} canWrite={canWrite} onOpen={setSelectedTask} onMoveDate={changeDueDate} />)}
          {!tasksQuery.isPending && !tasksQuery.error && !total && <div className="py-16 text-center"><CheckCircle2 className="mx-auto mb-3 size-8 text-muted-foreground" /><h3 className="font-semibold">A clear place for your next step</h3><p className="mt-1 text-sm text-muted-foreground">Create your first task to get this space moving.</p></div>}
          {tasksQuery.hasNextPage && <div className="py-4 text-center"><Button variant="outline" disabled={tasksQuery.isFetchingNextPage} onClick={() => tasksQuery.fetchNextPage()}>{tasksQuery.isFetchingNextPage ? "Loading…" : "Load more tasks"}</Button></div>}
        </>}
      </section>
    </div>
    <WorkspaceTaskPanel taskId={selectedTask} orgId={orgId} role={workspace.role} onClose={() => setSelectedTask(undefined)} onOpenTask={setSelectedTask} />
    {space && <WorkspaceStatusEditor open={statusEditor} onOpenChange={setStatusEditor} orgId={orgId} spaceId={space.id} statuses={statuses} onSaved={async () => { await Promise.all([client.invalidateQueries({ queryKey: ["work-statuses", orgId, space.id] }), client.invalidateQueries({ queryKey: ["work-tasks"] })]); }} />}
    <Dialog open={listDialog !== null} onOpenChange={open => { if (!open) setListDialog(null); }}><DialogContent className="app-theme"><DialogHeader><DialogTitle>{listDialog === "create" ? "Create a list" : "Rename list"}</DialogTitle></DialogHeader><form className="space-y-4" onSubmit={event => { event.preventDefault(); if (!scope || !listName.trim()) return; const action = listDialog === "create" ? createList({ data: { ...scope, name: listName, position: lists.length } }) : selectedListId ? renameList({ data: { listId: selectedListId, name: listName } }) : Promise.resolve(); void run(() => action, listDialog === "create" ? "List created" : "List renamed").then(ok => { if (ok) setListDialog(null); }); }}><Label htmlFor="work-list-name">List name</Label><Input id="work-list-name" value={listName} maxLength={80} required onChange={event => setListName(event.target.value)} /><Button disabled={!listName.trim()}>Save list</Button></form></DialogContent></Dialog>
  </div>;
}

function StatusDot({ status }: { status: UiStatus }) {
  const colors: Record<string, string> = { gray: "bg-muted-foreground", blue: "bg-primary", amber: "bg-warning", green: "bg-success", red: "bg-destructive", violet: "bg-chart-5" };
  const color = colors[status.color] ?? "bg-muted-foreground";
  return <span className={`size-2 rounded-full ${color}`} aria-hidden="true" />;
}
function TaskMeta({ task, people }: { task: TaskRow; people: { id: string; name: string; avatar: string | null }[] }) {
  return <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground"><span className="flex items-center gap-1"><UserRound className="size-3" />{task.task_assignees.length ? task.task_assignees.map(a => people.find(person => person.id === a.user_id)?.name ?? "Member").join(", ") : "Unassigned"}</span>{task.priority && <span className={`flex items-center gap-1 capitalize ${task.priority === "urgent" || task.priority === "high" ? "text-warning" : ""}`}><Flag className="size-3" />{task.priority}</span>}{task.due_date && <time className={isOverdue(task, userTimezone()) ? "font-medium text-destructive" : ""}>Due {task.due_date}</time>}<span>{task.subtask_count} subtasks</span><span>{task.checklist_done}/{task.checklist_total} checks</span></div>;
}
function TaskRowView({ task, people, onOpen }: { task: TaskRow; people: { id: string; name: string; avatar: string | null }[]; onOpen: () => void }) {
  return <button type="button" className="w-full rounded-md px-2 py-3 text-left hover:bg-accent/60 focus-visible:bg-accent" onClick={onOpen}><span className="block break-words text-sm font-medium">{task.title}</span><TaskMeta task={task} people={people} /></button>;
}
function TaskCard({ task, people, statuses, canWrite, onOpen, onMove, onDragStart, onDrop }: { task: TaskRow; people: { id: string; name: string; avatar: string | null }[]; statuses: UiStatus[]; canWrite: boolean; onOpen: () => void; onMove: (statusId: string) => void; onDragStart: (event: React.DragEvent) => void; onDrop: (event: React.DragEvent) => void }) {
  return <article draggable={canWrite} onDragStart={onDragStart} onDragOver={event => { if (canWrite) event.preventDefault(); }} onDrop={onDrop} className="rounded-md border border-border bg-card p-3 shadow-sm"><div className="flex items-start gap-1"><button type="button" className="min-w-0 flex-1 text-left" onClick={onOpen}><span className="block break-words text-sm font-medium">{task.title}</span></button><DropdownMenu><DropdownMenuTrigger asChild><Button variant="ghost" size="icon" className="size-7 shrink-0" aria-label={`Actions for ${task.title}`}><MoreHorizontal /></Button></DropdownMenuTrigger><DropdownMenuContent className="app-theme"><DropdownMenuItem onSelect={onOpen}>Open task</DropdownMenuItem>{canWrite && statuses.filter(status => status.id !== task.status_id).map(status => <DropdownMenuItem key={status.id} onSelect={() => onMove(status.id)}>Move to {status.name}</DropdownMenuItem>)}</DropdownMenuContent></DropdownMenu></div><TaskMeta task={task} people={people} /></article>;
}

function MyWork({ orgId, workspace, onOpen }: { orgId: string; workspace: Props["workspace"]; onOpen: (id: string) => void }) {
  const client = useQueryClient();
  const query = useQuery({ queryKey: ["my-work", orgId, userTimezone()], queryFn: () => myWork({ data: { orgId, timezone: userTimezone() } }) });
  const statusQueries = useQueries({ queries: workspace.spaces.map(space => ({ queryKey: ["work-statuses", orgId, space.id], queryFn: () => getStatuses({ data: { orgId, spaceId: space.id } }) })) });
  const groups = query.data?.groups;
  async function complete(task: TaskRow) {
    const index = workspace.spaces.findIndex(space => space.id === task.space_id);
    const statuses: UiStatus[] = (statusQueries[index]?.data ?? []).map(status => ({ ...status, category: status.category as UiStatus["category"] }));
    const done = firstDoneStatus(statuses); if (!done) { toast.error("No completed status is configured for this space."); return; }
    try { await moveTask({ data: { taskId: task.id, listId: task.list_id, statusId: done.id, position: task.position } }); await client.invalidateQueries({ queryKey: ["my-work"] }); await client.invalidateQueries({ queryKey: ["work-tasks"] }); toast.success("Task completed"); }
    catch (error) { toast.error(error instanceof Error ? error.message : "Could not complete the task."); }
  }
  return <section><header className="border-b border-border pb-5"><h2 className="text-xl font-semibold">My Work</h2><p className="mt-1 text-sm text-muted-foreground">Everything assigned to you across accessible spaces.</p></header>{query.isPending && <p className="py-16 text-center text-sm text-muted-foreground">Loading your work…</p>}{query.error && <p role="alert" className="py-10 text-center text-sm text-destructive">Your work could not be loaded. <Button variant="link" onClick={() => query.refetch()}>Retry</Button></p>}{groups && WORK_GROUPS.every(group => groups[group].length === 0) && <div className="py-20 text-center"><CheckCircle2 className="mx-auto mb-3 size-8 text-success" /><h3 className="font-semibold">Nothing assigned to you 🎉</h3><p className="mt-1 text-sm text-muted-foreground">Enjoy the clear queue.</p></div>}{groups && WORK_GROUPS.map(group => groups[group].length > 0 && <section key={group} className="border-b border-border py-5"><h3 className={`mb-2 text-sm font-semibold ${group === "Overdue" ? "text-destructive" : ""}`}>{group} <span className="font-normal text-muted-foreground">{groups[group].length}</span></h3><div>{groups[group].map(task => <div key={task.id} className="flex items-start gap-2 rounded-md px-2 py-3 hover:bg-accent/50"><Checkbox aria-label={`Complete ${task.title}`} onCheckedChange={checked => { if (checked === true) void complete(task as TaskRow); }} /><button type="button" className="min-w-0 flex-1 text-left" onClick={() => onOpen(task.id)}><span className="block break-words text-sm font-medium">{task.title}</span><span className="mt-1 block text-xs text-muted-foreground">{workspace.spaces.find(space => space.id === task.space_id)?.name ?? "Space"}{task.due_date ? ` · Due ${task.due_date}` : ""}</span></button><ChevronDown className="size-4 -rotate-90 text-muted-foreground" aria-hidden="true" /></div>)}</div></section>)}</section>;
}
