import { useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { FileText, Hash, ListTodo, Search as SearchIcon } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { PersonAvatar } from "@/components/person-avatar";
import { highlightParts, SEARCH_LIMITS } from "@/lib/inbox";
import { search } from "@/lib/search.functions";

export type SearchPick =
  | { type: "message"; channelId: string; messageId: string }
  | { type: "task"; taskId: string }
  | { type: "doc"; docId: string; spaceId: string }
  | { type: "person"; userId: string };

/** Highlighted segments render as text nodes, never HTML. */
export function Highlight({ text, q }: { text: string; q: string }) {
  return <>{highlightParts(text, q).map((p, i) => p.match ? <mark key={i} className="rounded-sm bg-warning/20 text-foreground">{p.text}</mark> : <span key={i}>{p.text}</span>)}</>;
}

export function WorkspaceSearch({ orgId, open, onOpenChange, onPick }: { orgId: string; open: boolean; onOpenChange: (open: boolean) => void; onPick: (pick: SearchPick) => void }) {
  const [q, setQ] = useState("");
  const [debounced, setDebounced] = useState("");
  const [active, setActive] = useState(0);
  useEffect(() => { const t = setTimeout(() => setDebounced(q.trim()), 250); return () => clearTimeout(t); }, [q]);
  useEffect(() => { if (!open) { setQ(""); setDebounced(""); } }, [open]);
  const results = useQuery({ queryKey: ["global-search", orgId, debounced], queryFn: () => search({ data: { orgId, q: debounced } }), enabled: open && debounced.length > 0, staleTime: 30_000, retry: false });
  const flat = useMemo(() => {
    const r = results.data;
    if (!r) return [] as { key: string; group: string; pick: SearchPick; node: React.ReactNode }[];
    return [
      ...r.tasks.map(t => ({ key: `t${t.id}`, group: "Tasks", pick: { type: "task", taskId: t.id } as SearchPick, node: <><ListTodo className="mt-0.5 size-4 shrink-0 text-muted-foreground" /><span className="min-w-0"><span className="block truncate text-sm font-medium"><Highlight text={t.title} q={debounced} /></span>{t.snippet && <span className="line-clamp-2 text-xs text-muted-foreground"><Highlight text={t.snippet} q={debounced} /></span>}</span></> })),
      ...r.docs.map(d => ({ key: `d${d.id}`, group: "Docs", pick: { type: "doc", docId: d.id, spaceId: d.space_id } as SearchPick, node: <><FileText className="mt-0.5 size-4 shrink-0 text-muted-foreground" /><span className="min-w-0"><span className="block truncate text-sm font-medium">{d.icon ? `${d.icon} ` : ""}<Highlight text={d.title} q={debounced} /></span>{d.snippet && <span className="line-clamp-2 text-xs text-muted-foreground"><Highlight text={d.snippet} q={debounced} /></span>}</span></> })),
      ...r.messages.map(m => ({ key: `m${m.id}`, group: "Messages", pick: { type: "message", channelId: m.channel_id, messageId: m.parent_id ?? m.id } as SearchPick, node: <><Hash className="mt-0.5 size-4 shrink-0 text-muted-foreground" /><span className="min-w-0"><span className="line-clamp-2 text-sm"><Highlight text={m.snippet} q={debounced} /></span><time className="text-xs text-muted-foreground">{new Date(m.created_at).toLocaleString()}</time></span></> })),
      ...r.people.map(p => ({ key: `p${p.id}`, group: "People", pick: { type: "person", userId: p.id } as SearchPick, node: <><PersonAvatar name={p.name} url={p.avatarUrl} size="xs" /><span className="min-w-0"><span className="block truncate text-sm font-medium"><Highlight text={p.name} q={debounced} /></span>{(p.title || p.email) && <span className="block truncate text-xs text-muted-foreground">{p.title ?? p.email}</span>}</span></> })),
    ];
  }, [results.data, debounced]);
  useEffect(() => setActive(0), [flat.length]);
  function choose(i: number) { const item = flat[i]; if (!item) return; onOpenChange(false); onPick(item.pick); }
  const groups = [...new Set(flat.map(f => f.group))];
  return <Dialog open={open} onOpenChange={onOpenChange}>
    <DialogContent className="app-theme top-[12%] max-h-[80dvh] translate-y-0 overflow-hidden p-0 sm:max-w-xl">
      <DialogHeader className="sr-only"><DialogTitle>Search workspace</DialogTitle><DialogDescription>Search tasks, docs, messages and people you can access.</DialogDescription></DialogHeader>
      <div className="flex items-center gap-2 border-b border-border px-4 py-3">
        <SearchIcon className="size-4 text-muted-foreground" aria-hidden="true" />
        <Input autoFocus role="combobox" aria-expanded={flat.length > 0} aria-controls="global-search-results" aria-activedescendant={flat[active] ? `gs-${flat[active].key}` : undefined} aria-label="Search workspace" placeholder="Search tasks, docs, messages and people…" maxLength={SEARCH_LIMITS.maxQuery} value={q} className="border-0 shadow-none focus-visible:ring-0"
          onChange={e => setQ(e.target.value)}
          onKeyDown={e => {
            if (e.key === "ArrowDown") { e.preventDefault(); setActive(a => Math.min(a + 1, flat.length - 1)); }
            if (e.key === "ArrowUp") { e.preventDefault(); setActive(a => Math.max(a - 1, 0)); }
            if (e.key === "Enter") { e.preventDefault(); choose(active); }
          }} />
      </div>
      <div id="global-search-results" role="listbox" aria-label="Search results" className="max-h-[60dvh] overflow-y-auto p-2">
        {!debounced && <p className="px-3 py-6 text-center text-sm text-muted-foreground">Type to search. Use ↑ ↓ and Enter to open.</p>}
        {debounced && results.isFetching && !results.data && <p className="px-3 py-6 text-center text-sm text-muted-foreground">Searching…</p>}
        {results.error && <p role="alert" className="px-3 py-6 text-center text-sm text-destructive">{results.error.message}</p>}
        {debounced && results.data && !flat.length && <p className="px-3 py-6 text-center text-sm text-muted-foreground">No results you can access.</p>}
        {groups.map(group => <section key={group} aria-label={group} className="mb-2">
          <h3 className="shell-label px-3 py-1 text-muted-foreground">{group}</h3>
          {flat.map((item, i) => item.group !== group ? null : <button key={item.key} id={`gs-${item.key}`} type="button" role="option" aria-selected={i === active} onMouseEnter={() => setActive(i)} onClick={() => choose(i)} className={`flex w-full items-start gap-3 rounded-md px-3 py-2 text-left ${i === active ? "bg-accent" : ""}`}>{item.node}</button>)}
        </section>)}
      </div>
    </DialogContent>
  </Dialog>;
}
