import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { EditorContent, useEditor } from "@tiptap/react";
import type { JSONContent } from "@tiptap/core";
import { Archive, ArchiveRestore, Eye, History, ImagePlus, MoreHorizontal, RotateCcw, Save, Smile, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuCheckboxItem, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { canEditDocs, canManageDocs, validateDocImage, type DocTreeRow } from "@/lib/docs";
import { archiveDoc, attachDocImage, getDoc, getDocImageUrls, getDocMeta, getDocVersion, listDocVersions, restoreDocVersion, saveDoc, saveDocTemplate, setDocVisible, uploadDocImage } from "@/lib/docs.functions";
import { getTasks } from "@/lib/work.functions";
import { SuggestStore, cleanPastedHtml, docExtensions, slashItems, type SuggestItem, type SuggestState } from "./doc-editor-extensions";

type Person = { id: string; name: string; is_guest: boolean };
type Props = {
  docId: string; orgId: string; spaceId: string; role: string; userId: string; people: Person[]; pages: DocTreeRow[];
  noticeTick: number; onOpenDoc: (id: string) => void; onOpenTask: (id: string) => void; onTreeChanged: () => void;
};
type SaveStatus = "saved" | "saving" | "unsaved" | "error";
const ICONS = ["📄", "📝", "📌", "📋", "✅", "💡", "🎯", "📈", "🧭", "🤝", "📣", "🗂️", "⚙️", "🔒", "🚀", "⭐"];
const imageCache = new Map<string, { url: string; until: number }>();

function useSuggest(store: SuggestStore) { return useSyncExternalStore(store.subscribe, store.get, () => null); }

export function SuggestMenu({ state }: { state: SuggestState | null }) {
  if (!state || !state.rect) return null;
  const top = Math.min(state.rect.bottom + 6, window.innerHeight - 260), left = Math.min(state.rect.left, window.innerWidth - 272);
  return <div role="listbox" aria-label={state.kind === "slash" ? "Insert block" : "Suggestions"} className="app-theme fixed z-50 max-h-64 w-64 overflow-y-auto rounded-md border border-border bg-popover p-1 text-popover-foreground shadow-md" style={{ top, left: Math.max(8, left) }}>
    {!state.items.length && <p className="px-2 py-2 text-sm text-muted-foreground">No matches</p>}
    {state.items.map((item, i) => <button key={item.id} type="button" role="option" aria-selected={i === state.index} className={`flex w-full flex-col items-start rounded-sm px-2 py-1.5 text-left text-sm ${i === state.index ? "bg-accent text-accent-foreground" : "hover:bg-accent/60"}`} onMouseDown={event => { event.preventDefault(); state.select(item); }}>
      <span className="truncate font-medium">{item.label}</span>{item.hint && <span className="truncate text-xs text-muted-foreground">{item.hint}</span>}
    </button>)}
  </div>;
}

async function resolveImage(orgId: string, path: string) {
  const hit = imageCache.get(path);
  if (hit && hit.until > Date.now()) return hit.url;
  const urls = await getDocImageUrls({ data: { orgId, paths: [path] } });
  const url = urls[path];
  if (url) imageCache.set(path, { url, until: Date.now() + 8 * 60_000 });
  return url;
}

/** Read-only renderer used for history previews (same allowlisted schema as the editor). */
function DocPreview({ orgId, body }: { orgId: string; body: unknown }) {
  const store = useMemo(() => new SuggestStore(), []);
  const editor = useEditor({ immediatelyRender: false, editable: false, content: body as JSONContent, extensions: docExtensions({ store, resolveImage: path => resolveImage(orgId, path), sources: { people: () => [], tasks: () => [], pages: () => [], slash: () => [] }, placeholder: "" }) });
  return <div className="doc-prose rounded-md border border-border p-4 [&_.ProseMirror]:min-h-0 [&_.ProseMirror]:pb-0"><EditorContent editor={editor} /></div>;
}

export function WorkspaceDocEditor({ docId, orgId, spaceId, role, userId, people, pages, noticeTick, onOpenDoc, onOpenTask, onTreeChanged }: Props) {
  const client = useQueryClient();
  const docQuery = useQuery({ queryKey: ["doc", docId], queryFn: () => getDoc({ data: { docId } }) });
  const doc = docQuery.data;
  const canEdit = canEditDocs(role) && !doc?.archived_at;
  const canManage = canManageDocs(role);
  const [title, setTitle] = useState("");
  const [icon, setIcon] = useState<string | null>(null);
  const [status, setStatus] = useState<SaveStatus>("saved");
  const [conflict, setConflict] = useState(false);
  const [history, setHistory] = useState(false);
  const [previewId, setPreviewId] = useState<string>();
  const [templateOpen, setTemplateOpen] = useState(false);
  const [templateName, setTemplateName] = useState("");
  const [uploading, setUploading] = useState(false);
  const base = useRef<string | undefined>(undefined);
  const loadedFor = useRef<string | undefined>(undefined);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const inflight = useRef(false);
  const pending = useRef(false);
  const dirty = useRef(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const editorRef = useRef<ReturnType<typeof useEditor>>(null);
  const latest = useRef({ title, icon, people, pages, docId, orgId, spaceId });
  latest.current = { title, icon, people, pages, docId, orgId, spaceId };
  const store = useMemo(() => new SuggestStore(), []);
  const suggest = useSuggest(store);

  const sources = useMemo(() => ({
    people: (q: string) => latest.current.people.filter(p => p.name.toLowerCase().includes(q.toLowerCase())).slice(0, 8).map(p => ({ id: p.id, label: p.name, ...(p.is_guest ? { hint: "Guest" } : {}) })),
    tasks: async (q: string): Promise<SuggestItem[]> => {
      const page = await getTasks({ data: { orgId: latest.current.orgId, spaceId: latest.current.spaceId, ...(q.trim() ? { search: q.trim().slice(0, 100) } : {}), limit: 8 } }).catch(() => ({ rows: [] as { id: string; title: string }[] }));
      return page.rows.map(t => ({ id: t.id, label: t.title }));
    },
    pages: (q: string) => latest.current.pages.filter(p => !p.archived_at && p.id !== latest.current.docId && p.title.toLowerCase().includes(q.toLowerCase())).slice(0, 8).map(p => ({ id: p.id, label: p.title, ...(p.icon ? { hint: p.icon } : {}) })),
    slash: (q: string) => slashItems(() => fileInput.current?.click()).filter(i => i.label.toLowerCase().includes(q.toLowerCase())),
  }), []);

  const flush = useCallback(async () => {
    if (!dirty.current || !editorRef.current) return;
    if (inflight.current) { pending.current = true; return; }
    const { title: t, icon: i, docId: id, orgId: o } = latest.current;
    if (!t.trim()) { setStatus("error"); return; }
    inflight.current = true; dirty.current = false; setStatus("saving");
    try {
      const result = await saveDoc({ data: { docId: id, orgId: o, title: t, icon: i, bodyJson: editorRef.current.getJSON(), ...(base.current ? { baseUpdatedAt: base.current } : {}) } });
      if (result.updated_at) base.current = result.updated_at;
      if (result.conflict) setConflict(true);
      setStatus(dirty.current ? "unsaved" : "saved");
      onTreeChanged();
    } catch (error) {
      dirty.current = true; setStatus("error");
      toast.error(error instanceof Error ? error.message : "This page could not be saved.");
    } finally {
      inflight.current = false;
      if (pending.current) { pending.current = false; void flush(); }
    }
  }, [onTreeChanged]);
  const schedule = useCallback(() => {
    dirty.current = true; setStatus("unsaved");
    clearTimeout(timer.current);
    timer.current = setTimeout(() => { void flush(); }, 1200);
  }, [flush]);

  async function upload(file: File) {
    const editor = editorRef.current;
    if (!editor || !canEdit) return;
    try { validateDocImage(file.name, file.type, file.size); } catch (error) { toast.error(error instanceof Error ? error.message : "Unsupported image."); return; }
    setUploading(true);
    try {
      const ticket = await uploadDocImage({ data: { docId, name: file.name, mime: file.type, size: file.size } });
      const response = await fetch(ticket.signedUrl, { method: "PUT", headers: { "Content-Type": file.type }, body: file });
      if (!response.ok) throw new Error("Upload failed. Please try again.");
      await attachDocImage({ data: { docId, path: ticket.path } });
      editor.chain().focus().setImage({ src: ticket.path, alt: file.name.slice(0, 200) }).run();
      schedule();
    } catch (error) { toast.error(error instanceof Error ? error.message : "Image upload failed."); }
    finally { setUploading(false); if (fileInput.current) fileInput.current.value = ""; }
  }
  const uploadRef = useRef(upload); uploadRef.current = upload;

  const editor = useEditor({
    immediatelyRender: false, editable: false, content: { type: "doc", content: [] },
    extensions: docExtensions({ store, sources, resolveImage: path => resolveImage(orgId, path) }),
    editorProps: {
      attributes: { "aria-label": "Page content", class: "focus-visible:outline-none" },
      transformPastedHTML: cleanPastedHtml,
      handlePaste: (_view, event) => { const files = [...(event.clipboardData?.files ?? [])].filter(f => f.type.startsWith("image/")); if (!files.length) return false; files.forEach(f => void uploadRef.current(f)); return true; },
      handleDrop: (_view, event) => { const files = [...((event as DragEvent).dataTransfer?.files ?? [])].filter(f => f.type.startsWith("image/")); if (!files.length) return false; event.preventDefault(); files.forEach(f => void uploadRef.current(f)); return true; },
      handleClick: (_view, _pos, event) => {
        const chip = (event.target as HTMLElement).closest<HTMLElement>("[data-type='taskLink'],[data-type='docLink']");
        const id = chip?.dataset["id"];
        if (!chip || !id) return false;
        if (chip.dataset["type"] === "taskLink") onOpenTask(id); else onOpenDoc(id);
        return true;
      },
    },
    onUpdate: () => { if (editorRef.current?.isEditable) schedule(); },
  }, []);
  editorRef.current = editor;

  const loadInto = useCallback((row: NonNullable<typeof doc>) => {
    if (!editorRef.current) return;
    editorRef.current.commands.setContent(row.body_json as JSONContent, { emitUpdate: false });
    setTitle(row.title); setIcon(row.icon); base.current = row.updated_at; dirty.current = false; setStatus("saved"); setConflict(false);
  }, []);
  useEffect(() => {
    if (!doc || !editor || loadedFor.current === doc.id) return;
    loadedFor.current = doc.id; loadInto(doc);
  }, [doc, editor, loadInto]);
  useEffect(() => { editor?.setEditable(Boolean(canEdit)); }, [editor, canEdit]);
  useEffect(() => () => { clearTimeout(timer.current); if (dirty.current) void flush(); }, [flush]);
  useEffect(() => {
    const warn = (event: BeforeUnloadEvent) => { if (dirty.current || inflight.current) event.preventDefault(); };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, []);
  // Soft conflict notice: someone else saved since we loaded or last saved.
  useEffect(() => {
    if (!noticeTick || !loadedFor.current) return;
    let live = true;
    void getDocMeta({ data: { docId } }).then(meta => {
      if (!live || !meta) return;
      if (meta.updated_by !== userId && base.current && meta.updated_at !== base.current && !inflight.current) setConflict(true);
      if (meta.archived_at !== doc?.archived_at || meta.client_visible !== doc?.client_visible) void docQuery.refetch();
    }).catch(() => {});
    return () => { live = false; };
  }, [noticeTick]); // eslint-disable-line react-hooks/exhaustive-deps

  async function reloadLatest() {
    const fresh = await docQuery.refetch();
    if (fresh.data) loadInto(fresh.data);
  }
  async function keepEditing() {
    const meta = await getDocMeta({ data: { docId } }).catch(() => null);
    if (meta?.updated_at) base.current = meta.updated_at;
    setConflict(false);
  }
  async function run(fn: () => Promise<unknown>, done: string) {
    try { await fn(); toast.success(done); await docQuery.refetch(); onTreeChanged(); await client.invalidateQueries({ queryKey: ["doc-versions", docId] }); }
    catch (error) { toast.error(error instanceof Error ? error.message : "That change could not be saved."); }
  }

  const versions = useQuery({ queryKey: ["doc-versions", docId], queryFn: () => listDocVersions({ data: { docId } }), enabled: history });
  const preview = useQuery({ queryKey: ["doc-version", previewId], queryFn: () => getDocVersion({ data: { versionId: previewId! } }), enabled: Boolean(previewId) });
  const author = (id: string) => people.find(p => p.id === id)?.name ?? "Teammate";

  if (docQuery.isPending) return <p className="py-16 text-center text-sm text-muted-foreground">Loading page…</p>;
  if (docQuery.error || !doc) return <p role="alert" className="py-16 text-center text-sm text-destructive">This page is unavailable. <Button variant="link" onClick={() => docQuery.refetch()}>Retry</Button></p>;
  const statusText = !canEdit ? (doc.archived_at ? "Archived · read-only" : "View only") : status === "saving" ? "Saving…" : status === "unsaved" ? "Unsaved changes" : status === "error" ? (title.trim() ? "Not saved" : "Title required") : "Saved";

  return <article className="mx-auto w-full max-w-3xl">
    <input ref={fileInput} type="file" accept="image/png,image/jpeg,image/gif,image/webp,image/avif" className="hidden" aria-label="Upload image" onChange={event => { const file = event.target.files?.[0]; if (file) void upload(file); }} />
    {doc.archived_at && <div role="status" className="mb-4 flex flex-wrap items-center gap-2 rounded-md border border-border bg-muted px-3 py-2 text-sm"><Archive className="size-4" />This page is archived and read-only.{canManage && <Button size="sm" variant="outline" className="ml-auto" onClick={() => void run(() => archiveDoc({ data: { docId, archived: false } }), "Page restored")}><ArchiveRestore />Restore page</Button>}</div>}
    {conflict && <div role="alert" className="mb-4 flex flex-wrap items-center gap-2 rounded-md border border-warning/50 bg-warning/10 px-3 py-2 text-sm"><span className="min-w-0 flex-1">Someone else saved this page since you opened it.</span><Button size="sm" variant="outline" onClick={() => void reloadLatest()}>Reload latest</Button><Button size="sm" variant="ghost" onClick={() => void keepEditing()}>Keep editing</Button></div>}
    <header className="mb-6 flex items-start gap-2">
      {canEdit ? <Popover><PopoverTrigger asChild><Button variant="ghost" size="icon" className="mt-1 size-10 shrink-0 text-2xl" aria-label={icon ? `Change page icon ${icon}` : "Add page icon"}>{icon ?? <Smile className="size-5 text-muted-foreground" />}</Button></PopoverTrigger>
        <PopoverContent className="app-theme w-64"><div className="grid grid-cols-8 gap-1">{ICONS.map(e => <button key={e} type="button" className="rounded p-1 text-xl hover:bg-accent focus-visible:outline-2 focus-visible:outline-ring" aria-label={`Use ${e}`} onClick={() => { setIcon(e); schedule(); }}>{e}</button>)}</div>{icon && <Button variant="ghost" size="sm" className="mt-2 w-full" onClick={() => { setIcon(null); schedule(); }}><X />Remove icon</Button>}</PopoverContent></Popover>
        : icon && <span className="mt-1 text-3xl" aria-hidden="true">{icon}</span>}
      <div className="min-w-0 flex-1">
        {canEdit ? <input aria-label="Page title" value={title} maxLength={200} placeholder="Untitled" className="w-full bg-transparent text-2xl font-semibold outline-none placeholder:text-muted-foreground sm:text-3xl" onChange={event => { setTitle(event.target.value); schedule(); }} onKeyDown={event => { if (event.key === "Enter") { event.preventDefault(); editor?.commands.focus("start"); } }} />
          : <h1 className="break-words text-2xl font-semibold sm:text-3xl">{doc.title}</h1>}
        <p className="mt-1 flex flex-wrap items-center gap-x-3 text-xs text-muted-foreground"><span aria-live="polite">{statusText}</span>{doc.client_visible && <span className="inline-flex items-center gap-1"><Eye className="size-3" />Visible to client guests</span>}{uploading && <span>Uploading image…</span>}</p>
      </div>
      <div className="flex shrink-0 gap-1">
        {canEdit && <Button variant="ghost" size="icon" aria-label="Insert image" title="Insert image" onClick={() => fileInput.current?.click()}><ImagePlus /></Button>}
        <Button variant="ghost" size="icon" aria-label="Version history" title="Version history" onClick={() => setHistory(true)}><History /></Button>
        {canManage && <DropdownMenu><DropdownMenuTrigger asChild><Button variant="ghost" size="icon" aria-label="Page actions"><MoreHorizontal /></Button></DropdownMenuTrigger><DropdownMenuContent align="end" className="app-theme w-60">
          <DropdownMenuCheckboxItem checked={doc.client_visible} disabled={Boolean(doc.archived_at)} onCheckedChange={value => void run(() => setDocVisible({ data: { docId, clientVisible: value === true } }), value ? "Visible to client guests" : "Hidden from client guests")}>Visible to client guests</DropdownMenuCheckboxItem>
          <DropdownMenuItem disabled={Boolean(doc.archived_at)} onSelect={() => { setTemplateName(title.slice(0, 80)); setTemplateOpen(true); }}><Save />Save as template</DropdownMenuItem>
          <DropdownMenuSeparator />
          {doc.archived_at ? <DropdownMenuItem onSelect={() => void run(() => archiveDoc({ data: { docId, archived: false } }), "Page restored")}><ArchiveRestore />Restore page</DropdownMenuItem>
            : <DropdownMenuItem onSelect={() => { if (window.confirm("Archive this page and its subpages? They become read-only.")) void run(() => archiveDoc({ data: { docId, archived: true } }), "Page archived"); }}><Archive />Archive page</DropdownMenuItem>}
        </DropdownMenuContent></DropdownMenu>}
      </div>
    </header>
    <div className="doc-prose"><EditorContent editor={editor} /></div>
    <SuggestMenu state={suggest} />

    <Sheet open={history} onOpenChange={open => { setHistory(open); if (!open) setPreviewId(undefined); }}>
      <SheetContent className="app-theme w-full overflow-y-auto sm:max-w-xl">
        <SheetHeader><SheetTitle>Version history</SheetTitle></SheetHeader>
        <p className="mt-1 text-xs text-muted-foreground">A snapshot is kept at most every 2 minutes; the last 50 are saved.</p>
        {versions.isPending && <p className="py-8 text-sm text-muted-foreground">Loading versions…</p>}
        <ol className="mt-4 space-y-1">{(versions.data ?? []).map(v => <li key={v.id}><button type="button" className={`w-full rounded-md px-3 py-2 text-left text-sm hover:bg-accent ${previewId === v.id ? "bg-accent" : ""}`} onClick={() => setPreviewId(v.id)}><span className="font-medium">Version {v.version}</span><span className="block text-xs text-muted-foreground">{new Date(v.created_at).toLocaleString()} · {author(v.author_id)}</span></button></li>)}</ol>
        {previewId && <section className="mt-5 border-t border-border pt-4" aria-label="Version preview">
          {preview.isPending ? <p className="text-sm text-muted-foreground">Loading version…</p> : preview.data && <>
            <div className="mb-3 flex items-center gap-2"><h3 className="min-w-0 flex-1 truncate font-semibold">{preview.data.title}</h3>{canEdit && <Button size="sm" onClick={() => void run(async () => { await flush(); const r = await restoreDocVersion({ data: { versionId: previewId } }); const fresh = await docQuery.refetch(); if (fresh.data) loadInto(fresh.data); return r; }, `Restored version ${preview.data!.version} as a new version`)}><RotateCcw />Restore</Button>}</div>
            <DocPreview key={previewId} orgId={orgId} body={preview.data.body_json} />
          </>}
        </section>}
      </SheetContent>
    </Sheet>
    <Dialog open={templateOpen} onOpenChange={setTemplateOpen}><DialogContent className="app-theme"><DialogHeader><DialogTitle>Save as template</DialogTitle></DialogHeader>
      <form className="space-y-3" onSubmit={event => { event.preventDefault(); const bodyJson = editor?.getJSON(); void run(() => saveDocTemplate({ data: { orgId, name: templateName, bodyJson } }), "Template saved").then(() => { setTemplateOpen(false); void client.invalidateQueries({ queryKey: ["doc-templates", orgId] }); }); }}>
        <Label htmlFor="template-name">Template name</Label><Input id="template-name" value={templateName} maxLength={80} required onChange={event => setTemplateName(event.target.value)} />
        <p className="text-xs text-muted-foreground">Images, people, task and page mentions are not allowed in templates.</p>
        <Button disabled={!templateName.trim()}>Save template</Button>
      </form></DialogContent></Dialog>
  </article>;
}
