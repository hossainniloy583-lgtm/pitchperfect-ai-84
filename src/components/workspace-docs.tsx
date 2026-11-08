import { useEffect, useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Archive, ArrowLeft, ChevronDown, ChevronRight, Eye, FilePlus2, FileText, LayoutTemplate, ListTodo, MoreHorizontal, PanelLeft, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { subscribeChatChanges } from "@/lib/chat-realtime";
import { buildDocTree, canEditDocs, canManageDocs, canPlaceDoc, flattenDocTree, type DocTreeNode, type DocTreeRow } from "@/lib/docs";
import { archiveDoc, archiveDocTemplate, createDoc, listDocTemplates, listDocs, moveDoc, reorderDocs } from "@/lib/docs.functions";
import { positionAt } from "@/lib/work-ui";
import { listSpacePeople } from "@/lib/work.functions";
import type { getWorkspace, listWorkspaceOrgs } from "@/lib/workspaces.functions";
import { WorkspaceDocEditor } from "./workspace-doc-editor";

type Props = {
  orgId: string; orgs: Awaited<ReturnType<typeof listWorkspaceOrgs>>; workspace: Awaited<ReturnType<typeof getWorkspace>>;
  spaceId?: string | undefined; docId?: string | undefined;
  onOrg: (id: string) => unknown; onSpace: (id: string) => unknown; onDoc: (id: string | undefined) => unknown;
  onChat: () => unknown; onTasks: (spaceId: string) => unknown; onOpenTask: (id: string) => unknown;
};
type Row = DocTreeRow & { updated_by: string | null };

export function WorkspaceDocs({ orgId, orgs, workspace, spaceId, docId, onOrg, onSpace, onDoc, onChat, onTasks, onOpenTask }: Props) {
  const client = useQueryClient();
  const space = workspace.spaces.find(s => s.id === spaceId) ?? workspace.spaces[0];
  const role = workspace.role;
  const canEdit = canEditDocs(role), canManage = canManageDocs(role);
  const scope = space ? { orgId, spaceId: space.id } : undefined;
  const docsKey = ["docs", orgId, space?.id];
  const docsQuery = useQuery({ queryKey: docsKey, queryFn: () => listDocs({ data: scope! }), enabled: Boolean(scope) });
  const peopleQuery = useQuery({ queryKey: ["work-people", orgId, space?.id], queryFn: () => listSpacePeople({ data: scope! }), enabled: Boolean(scope) });
  const templatesQuery = useQuery({ queryKey: ["doc-templates", orgId], queryFn: () => listDocTemplates({ data: { orgId } }), enabled: canEdit });
  const [override, setOverride] = useState<Record<string, Pick<Row, "parent_id" | "position">>>({});
  const rows: Row[] = useMemo(() => (docsQuery.data ?? []).map(r => ({ ...r, ...override[r.id] }) as Row), [docsQuery.data, override]);
  const active = rows.filter(r => !r.archived_at);
  const archived = rows.filter(r => r.archived_at && !rows.some(p => p.id === r.parent_id && p.archived_at));
  const tree = useMemo(() => buildDocTree(active), [active]);
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [showArchived, setShowArchived] = useState(false);
  const [mobileTree, setMobileTree] = useState(false);
  const [templateFor, setTemplateFor] = useState<{ parentId: string | null } | null>(null);
  const [moveFor, setMoveFor] = useState<Row | null>(null);
  const [moveTarget, setMoveTarget] = useState("root");
  const [dragging, setDragging] = useState<string>();
  const [userId, setUserId] = useState("");
  const [noticeTick, setNoticeTick] = useState(0);
  const selected = rows.find(r => r.id === docId) ? docId : undefined;

  useEffect(() => { void supabase.auth.getUser().then(({ data }) => setUserId(data.user?.id ?? "")); }, []);
  useEffect(() => {
    let stop: (() => unknown) | undefined, live = true;
    void subscribeChatChanges(() => {}, undefined, notice => {
      if (!notice.spaceId || notice.spaceId === space?.id) void client.invalidateQueries({ queryKey: ["docs", orgId, space?.id] });
      if (notice.docId && notice.docId === docId) setNoticeTick(t => t + 1);
    }).then(unsubscribe => { if (live) stop = unsubscribe; else void unsubscribe(); }).catch(() => {});
    return () => { live = false; void stop?.(); };
  }, [client, orgId, space?.id, docId]);
  // Expand the ancestors of the open page.
  useEffect(() => {
    if (!docId) return;
    const next = new Set(expanded); let current = rows.find(r => r.id === docId)?.parent_id ?? null; let changed = false;
    while (current) { if (!next.has(current)) { next.add(current); changed = true; } current = rows.find(r => r.id === current)?.parent_id ?? null; }
    if (changed) setExpanded(next);
  }, [docId, rows]); // eslint-disable-line react-hooks/exhaustive-deps

  const refreshTree = () => void client.invalidateQueries({ queryKey: docsKey });
  async function create(parentId: string | null, templateId?: string) {
    if (!scope) return;
    try {
      const result = await createDoc({ data: { ...scope, parentId, ...(templateId ? { templateId } : { title: "Untitled" }) } });
      await client.invalidateQueries({ queryKey: docsKey });
      if (parentId) setExpanded(e => new Set(e).add(parentId));
      setTemplateFor(null); setMobileTree(false);
      if (result.id) onDoc(result.id);
    } catch (error) { toast.error(error instanceof Error ? error.message : "The page could not be created."); }
  }
  async function move(id: string, parentId: string | null, position: number) {
    if (!canPlaceDoc(active, id, parentId)) { toast.error("Pages can be nested at most 3 levels deep."); return; }
    const previous = override;
    setOverride(o => ({ ...o, [id]: { parent_id: parentId, position } }));
    try { await moveDoc({ data: { docId: id, parentId, position } }); await client.invalidateQueries({ queryKey: docsKey }); setOverride(previous); }
    catch (error) { setOverride(previous); toast.error(error instanceof Error ? error.message : "The page could not be moved. It was put back."); }
  }
  function siblings(parentId: string | null, except?: string) { return active.filter(r => r.parent_id === parentId && r.id !== except).sort((a, b) => a.position - b.position || a.id.localeCompare(b.id)); }
  function dropBefore(target: Row) {
    if (!dragging || dragging === target.id) return;
    const list = siblings(target.parent_id, dragging);
    void move(dragging, target.parent_id, positionAt(list, list.findIndex(r => r.id === target.id)));
  }
  async function shift(row: Row, delta: -1 | 1) {
    if (!scope) return;
    const list = siblings(row.parent_id); const i = list.findIndex(r => r.id === row.id); const j = i + delta;
    if (j < 0 || j >= list.length) return;
    const ids = list.map(r => r.id); [ids[i], ids[j]] = [ids[j]!, ids[i]!];
    try { await reorderDocs({ data: { ...scope, parentId: row.parent_id, ids } }); refreshTree(); }
    catch (error) { toast.error(error instanceof Error ? error.message : "The page could not be reordered."); }
  }

  function TreeRow({ node }: { node: DocTreeNode<Row> }) {
    const open = expanded.has(node.id);
    return <li>
      <div draggable={canEdit} onDragStart={event => { event.dataTransfer.setData("text/doc-id", node.id); event.dataTransfer.effectAllowed = "move"; setDragging(node.id); }} onDragEnd={() => setDragging(undefined)}
        onDragOver={event => { if (dragging && dragging !== node.id) event.preventDefault(); }} onDrop={event => { event.preventDefault(); dropBefore(node); setDragging(undefined); }}
        className={`group flex items-center gap-0.5 rounded-md pr-1 ${selected === node.id ? "bg-accent text-accent-foreground" : "hover:bg-accent/50"} ${dragging === node.id ? "opacity-50" : ""}`} style={{ paddingLeft: `${(node.depth - 1) * 14}px` }}>
        <Button variant="ghost" size="icon" className={`size-7 shrink-0 ${node.children.length ? "" : "invisible"}`} aria-label={open ? `Collapse ${node.title}` : `Expand ${node.title}`} aria-expanded={open} onClick={() => setExpanded(e => { const n = new Set(e); if (n.has(node.id)) n.delete(node.id); else n.add(node.id); return n; })}>{open ? <ChevronDown /> : <ChevronRight />}</Button>
        <button type="button" className="flex min-w-0 flex-1 items-center gap-2 py-1.5 text-left text-sm focus-visible:outline-2 focus-visible:outline-ring" aria-current={selected === node.id ? "page" : undefined} onClick={() => { onDoc(node.id); setMobileTree(false); }}>
          <span className="w-5 shrink-0 text-center" aria-hidden="true">{node.icon ?? <FileText className="inline size-4 text-muted-foreground" />}</span>
          <span className="truncate">{node.title}</span>{node.client_visible && <Eye className="size-3 shrink-0 text-muted-foreground" aria-label="Visible to client guests" />}
        </button>
        {canEdit && <DropdownMenu><DropdownMenuTrigger asChild><Button variant="ghost" size="icon" className="size-7 shrink-0 opacity-100 lg:opacity-0 lg:group-hover:opacity-100 lg:group-focus-within:opacity-100" aria-label={`Actions for ${node.title}`}><MoreHorizontal /></Button></DropdownMenuTrigger>
          <DropdownMenuContent className="app-theme" align="end">
            <DropdownMenuItem disabled={node.depth >= 3} onSelect={() => void create(node.id)}><Plus />New subpage</DropdownMenuItem>
            <DropdownMenuItem disabled={node.depth >= 3} onSelect={() => setTemplateFor({ parentId: node.id })}><LayoutTemplate />Subpage from template</DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem onSelect={() => void shift(node, -1)}>Move up</DropdownMenuItem>
            <DropdownMenuItem onSelect={() => void shift(node, 1)}>Move down</DropdownMenuItem>
            <DropdownMenuItem onSelect={() => { setMoveFor(node); setMoveTarget(node.parent_id ?? "root"); }}>Move to…</DropdownMenuItem>
            {canManage && <><DropdownMenuSeparator /><DropdownMenuItem onSelect={() => { if (window.confirm(`Archive “${node.title}” and its subpages?`)) void archiveDoc({ data: { docId: node.id, archived: true } }).then(refreshTree, error => toast.error(error instanceof Error ? error.message : "Could not archive.")); }}><Archive />Archive</DropdownMenuItem></>}
          </DropdownMenuContent></DropdownMenu>}
      </div>
      {open && node.children.length > 0 && <ul>{node.children.map(child => <TreeRow key={child.id} node={child} />)}</ul>}
    </li>;
  }

  const treePanel = <nav aria-label="Pages" className="flex min-h-0 flex-col">
    <div className="mb-2 flex items-center gap-1"><h2 className="shell-label flex-1 text-muted-foreground">Pages</h2>
      {canEdit && <><Button variant="ghost" size="icon" className="size-8" aria-label="New page" title="New page" onClick={() => void create(null)}><FilePlus2 /></Button><Button variant="ghost" size="icon" className="size-8" aria-label="New page from template" title="New from template" onClick={() => setTemplateFor({ parentId: null })}><LayoutTemplate /></Button></>}
    </div>
    {docsQuery.isPending && <p className="px-2 py-3 text-sm text-muted-foreground">Loading pages…</p>}
    {docsQuery.error && <p role="alert" className="px-2 text-sm text-destructive">Pages could not be loaded. <Button variant="link" className="h-auto p-0" onClick={() => docsQuery.refetch()}>Retry</Button></p>}
    <ul onDragOver={event => { if (dragging) event.preventDefault(); }}>{tree.map(node => <TreeRow key={node.id} node={node} />)}</ul>
    {canEdit && dragging && <div className="mt-1 rounded-md border border-dashed border-border px-2 py-2 text-center text-xs text-muted-foreground" onDragOver={event => event.preventDefault()} onDrop={event => { event.preventDefault(); const list = siblings(null, dragging); void move(dragging, null, positionAt(list, list.length)); setDragging(undefined); }}>Drop here to move to the top level</div>}
    {archived.length > 0 && <div className="mt-4"><Button variant="ghost" size="sm" className="w-full justify-start text-muted-foreground" aria-expanded={showArchived} onClick={() => setShowArchived(v => !v)}><Archive />Archived ({archived.length})</Button>
      {showArchived && <ul>{archived.map(r => <li key={r.id}><button type="button" className={`w-full truncate rounded-md px-3 py-1.5 text-left text-sm text-muted-foreground hover:bg-accent/50 ${selected === r.id ? "bg-accent" : ""}`} onClick={() => { onDoc(r.id); setMobileTree(false); }}>{r.icon ? `${r.icon} ` : ""}{r.title}</button></li>)}</ul>}
    </div>}
  </nav>;

  const parentChoices = moveFor ? flattenDocTree(tree).filter(n => n.id !== moveFor.id && canPlaceDoc(active, moveFor.id, n.id)) : [];
  const templates = templatesQuery.data ?? [];

  return <div className="overflow-hidden rounded-lg border border-border bg-card">
    <div className="flex min-h-[calc(100dvh-190px)] flex-col lg:flex-row">
      <aside aria-label="Docs navigation" className="shrink-0 border-b border-border p-4 lg:w-64 lg:border-r lg:border-b-0">
        <Select value={orgId} onValueChange={onOrg}><SelectTrigger aria-label="Docs organization"><SelectValue /></SelectTrigger><SelectContent className="app-theme">{orgs.map(org => <SelectItem key={org.id} value={org.id}>{org.name}</SelectItem>)}</SelectContent></Select>
        <Button variant="ghost" className="mt-4 w-full justify-start text-muted-foreground" onClick={onChat}><ArrowLeft />Back to chat</Button>
        <h2 className="shell-label mb-2 mt-5 text-muted-foreground">Space docs</h2>
        <div className="flex gap-1 overflow-x-auto pb-1 lg:block lg:space-y-1 lg:overflow-visible">{workspace.spaces.map(item => <Button key={item.id} variant={item.id === space?.id ? "secondary" : "ghost"} className="shrink-0 justify-start lg:w-full" onClick={() => onSpace(item.id)}><FileText /><span className="truncate">{item.name}</span></Button>)}</div>
        <div className="mt-5 hidden lg:block">{treePanel}</div>
      </aside>
      <section aria-label="Docs" className="min-w-0 flex-1 p-3 sm:p-6">
        {!space ? <div className="py-20 text-center"><h2 className="font-semibold">No spaces available</h2><p className="mt-2 text-sm text-muted-foreground">Ask a workspace manager to assign you a space.</p></div> : <>
          <div className="mb-4 flex items-center gap-2">
            <Button variant="outline" size="sm" className="lg:hidden" onClick={() => setMobileTree(true)}><PanelLeft />Pages</Button>
            <h2 className="min-w-0 flex-1 truncate text-sm font-medium text-muted-foreground">{space.name}</h2>
            <Button variant="ghost" size="sm" onClick={() => onTasks(space.id)}><ListTodo />Tasks</Button>
          </div>
          {selected && scope ? <WorkspaceDocEditor key={selected} docId={selected} orgId={orgId} spaceId={space.id} role={role} userId={userId} people={peopleQuery.data ?? []} pages={rows} noticeTick={noticeTick} onOpenDoc={id => onDoc(id)} onOpenTask={id => onOpenTask(id)} onTreeChanged={refreshTree} />
            : docsQuery.isSuccess && <div className="py-20 text-center">
              <FileText className="mx-auto mb-3 size-8 text-muted-foreground" />
              <h3 className="font-semibold">{active.length ? "Choose a page" : "No pages yet"}</h3>
              <p className="mt-1 text-sm text-muted-foreground">{active.length ? "Pick a page from the list to read or edit it." : canEdit ? "Write meeting notes, briefs and SOPs alongside your tasks." : "Nothing has been shared with you here yet."}</p>
              {canEdit && !active.length && <div className="mt-5 flex flex-wrap justify-center gap-2"><Button onClick={() => void create(null)}><Plus />Create your first page</Button><Button variant="outline" onClick={() => setTemplateFor({ parentId: null })}><LayoutTemplate />Start from a template</Button></div>}
              {active.length > 0 && <Button variant="outline" className="mt-5 lg:hidden" onClick={() => setMobileTree(true)}><PanelLeft />Show pages</Button>}
            </div>}
        </>}
      </section>
    </div>
    <Sheet open={mobileTree} onOpenChange={setMobileTree}><SheetContent side="left" className="app-theme w-[88vw] max-w-sm overflow-y-auto"><SheetHeader><SheetTitle>{space?.name ?? "Pages"}</SheetTitle></SheetHeader><div className="mt-4">{treePanel}</div></SheetContent></Sheet>
    <Dialog open={templateFor !== null} onOpenChange={open => { if (!open) setTemplateFor(null); }}><DialogContent className="app-theme"><DialogHeader><DialogTitle>New page from template</DialogTitle></DialogHeader>
      {templatesQuery.isPending && <p className="text-sm text-muted-foreground">Loading templates…</p>}
      <ul className="space-y-1">{templates.map(t => <li key={t.id} className="flex items-center gap-1"><Button variant="ghost" className="min-w-0 flex-1 justify-start" onClick={() => void create(templateFor?.parentId ?? null, t.id)}><LayoutTemplate /><span className="truncate">{t.name}</span>{!t.org_id && <span className="ml-auto text-xs text-muted-foreground">Built-in</span>}</Button>
        {canManage && t.org_id && <Button variant="ghost" size="icon" aria-label={`Archive template ${t.name}`} onClick={() => void archiveDocTemplate({ data: { templateId: t.id } }).then(() => templatesQuery.refetch(), error => toast.error(error instanceof Error ? error.message : "Could not archive the template."))}><Trash2 /></Button>}</li>)}</ul>
      <Button variant="outline" onClick={() => void create(templateFor?.parentId ?? null)}><Plus />Blank page</Button>
    </DialogContent></Dialog>
    <Dialog open={moveFor !== null} onOpenChange={open => { if (!open) setMoveFor(null); }}><DialogContent className="app-theme"><DialogHeader><DialogTitle>Move “{moveFor?.title}”</DialogTitle></DialogHeader>
      <Label htmlFor="move-parent">New parent</Label>
      <Select value={moveTarget} onValueChange={setMoveTarget}><SelectTrigger id="move-parent" aria-label="New parent page"><SelectValue /></SelectTrigger><SelectContent className="app-theme"><SelectItem value="root">Top level</SelectItem>{parentChoices.map(n => <SelectItem key={n.id} value={n.id}>{"— ".repeat(n.depth - 1)}{n.title}</SelectItem>)}</SelectContent></Select>
      <p className="text-xs text-muted-foreground">Pages can be nested up to three levels.</p>
      <Button onClick={() => { if (!moveFor) return; const parentId = moveTarget === "root" ? null : moveTarget; const list = siblings(parentId, moveFor.id); void move(moveFor.id, parentId, positionAt(list, list.length)); if (parentId) setExpanded(e => new Set(e).add(parentId)); setMoveFor(null); }}>Move page</Button>
    </DialogContent></Dialog>
  </div>;
}
