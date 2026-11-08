import { useEffect, useState } from "react";
import { Extension, type AnyExtension, type Editor, type Range } from "@tiptap/core";
import StarterKit from "@tiptap/starter-kit";
import Image, { type ImageOptions } from "@tiptap/extension-image";
import Mention from "@tiptap/extension-mention";
import { TaskItem, TaskList } from "@tiptap/extension-list";
import { TableKit } from "@tiptap/extension-table";
import { Placeholder } from "@tiptap/extensions";
import Suggestion, { type SuggestionKeyDownProps, type SuggestionProps } from "@tiptap/suggestion";
import { PluginKey } from "@tiptap/pm/state";
import { NodeViewWrapper, ReactNodeViewRenderer, type ReactNodeViewProps } from "@tiptap/react";
import { safeChatUrl } from "@/lib/chat-ui";

/** Only the allowlisted node/mark types from src/lib/docs.ts are registered; anything else in pasted HTML is dropped by the schema. */
export type SuggestKind = "slash" | "mention" | "taskLink" | "docLink";
export type SuggestItem = { id: string; label: string; hint?: string; run?: (editor: Editor, range: Range) => void };
export type SuggestState = { kind: SuggestKind; items: SuggestItem[]; index: number; rect: DOMRect | null; select: (item: SuggestItem) => void };

export class SuggestStore {
  private state: SuggestState | null = null;
  private listeners = new Set<() => void>();
  get = () => this.state;
  set = (next: SuggestState | null) => { this.state = next; this.listeners.forEach(l => l()); };
  subscribe = (listener: () => void) => { this.listeners.add(listener); return () => { this.listeners.delete(listener); }; };
}

function render(kind: SuggestKind, store: SuggestStore) {
  return () => {
    const show = (p: SuggestionProps<SuggestItem>, keepIndex: boolean) => {
      const previous = store.get();
      const index = keepIndex && previous ? Math.min(previous.index, Math.max(0, p.items.length - 1)) : 0;
      store.set({ kind, items: p.items, index, rect: p.clientRect?.() ?? null, select: item => p.command(item) });
    };
    return {
      onStart: (p: SuggestionProps<SuggestItem>) => show(p, false),
      onUpdate: (p: SuggestionProps<SuggestItem>) => show(p, true),
      onKeyDown: ({ event }: SuggestionKeyDownProps) => {
        const s = store.get();
        if (!s) return false;
        if (event.key === "Escape") { store.set(null); return true; }
        if (!s.items.length) return false;
        if (event.key === "ArrowDown") { store.set({ ...s, index: (s.index + 1) % s.items.length }); return true; }
        if (event.key === "ArrowUp") { store.set({ ...s, index: (s.index - 1 + s.items.length) % s.items.length }); return true; }
        if (event.key === "Enter" || event.key === "Tab") { const item = s.items[s.index]; if (item) s.select(item); return true; }
        return false;
      },
      onExit: () => store.set(null),
    };
  };
}

type Sources = {
  people: (query: string) => SuggestItem[] | Promise<SuggestItem[]>;
  tasks: (query: string) => SuggestItem[] | Promise<SuggestItem[]>;
  pages: (query: string) => SuggestItem[] | Promise<SuggestItem[]>;
  slash: (query: string) => SuggestItem[];
};

function mentionKind(name: "mention" | "taskLink" | "docLink", char: string, prefix: string, store: SuggestStore, items: (q: string) => SuggestItem[] | Promise<SuggestItem[]>) {
  return Mention.extend({ name }).configure({
    HTMLAttributes: { class: "doc-chip" },
    renderText: ({ node }) => `${prefix}${node.attrs["label"] ?? ""}`,
    renderHTML: ({ node }) => ["span", { class: "doc-chip", "data-type": name, "data-id": node.attrs["id"], "data-label": node.attrs["label"] ?? "" }, `${prefix}${node.attrs["label"] ?? ""}`],
    suggestion: {
      char, pluginKey: new PluginKey(`doc-${name}`), allowSpaces: name !== "mention",
      items: ({ query }) => items(query),
      command: ({ editor, range, props }) => {
        const item = props as unknown as SuggestItem;
        editor.chain().focus().insertContentAt(range, [{ type: name, attrs: { id: item.id, label: item.label.slice(0, 200), mentionSuggestionChar: char } }, { type: "text", text: " " }]).run();
      },
      render: render(name, store),
    },
  });
}

function DocImageView({ node, extension, selected }: ReactNodeViewProps) {
  const src = String(node.attrs["src"] ?? "");
  const [url, setUrl] = useState<string>();
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let live = true;
    setFailed(false);
    (extension.options as DocImageOptions).resolve(src).then(value => { if (live) { setUrl(value); setFailed(!value); } }).catch(() => { if (live) setFailed(true); });
    return () => { live = false; };
  }, [src, extension.options]);
  return <NodeViewWrapper className="doc-image my-3" data-drag-handle>
    {url ? <img src={url} alt={String(node.attrs["alt"] ?? "")} loading="lazy" className={selected ? "outline outline-2 outline-ring" : ""} onError={() => setFailed(true)} />
      : <div className="rounded-md border border-dashed border-border px-3 py-6 text-center text-sm text-muted-foreground">{failed ? "Image unavailable" : "Loading image…"}</div>}
  </NodeViewWrapper>;
}
type DocImageOptions = ImageOptions & { resolve: (path: string) => Promise<string | undefined> };
const DocImage = Image.extend<DocImageOptions>({
  addOptions() { return { ...(this.parent?.() as ImageOptions), resolve: async () => undefined }; },
  // Only Rover workspace-file images survive paste; external <img> tags are dropped.
  parseHTML() { return [{ tag: "img[data-rover-path]", getAttrs: el => ({ src: (el as HTMLElement).getAttribute("data-rover-path") }) }]; },
  renderHTML({ HTMLAttributes }) { return ["img", { "data-rover-path": HTMLAttributes["src"], alt: HTMLAttributes["alt"] ?? "" }]; },
  addNodeView() { return ReactNodeViewRenderer(DocImageView); },
});

export function docExtensions(options: { store: SuggestStore; sources: Sources; resolveImage: (path: string) => Promise<string | undefined>; placeholder?: string }): AnyExtension[] {
  const { store, sources } = options;
  const slash = Extension.create({
    name: "slashCommand",
    addProseMirrorPlugins() {
      return [Suggestion<SuggestItem>({
        editor: this.editor, char: "/", pluginKey: new PluginKey("doc-slash"),
        items: ({ query }) => sources.slash(query),
        command: ({ editor, range, props }) => props.run?.(editor, range),
        render: render("slash", store),
      })];
    },
  });
  return [
    StarterKit.configure({
      heading: { levels: [1, 2, 3] },
      link: { openOnClick: false, autolink: true, linkOnPaste: true, defaultProtocol: "https", isAllowedUri: url => Boolean(safeChatUrl(url)), HTMLAttributes: { target: "_blank", rel: "noopener noreferrer nofollow", class: null } },
    }),
    TaskList, TaskItem.configure({ nested: true }),
    TableKit.configure({ table: { resizable: false } }),
    DocImage.configure({ resolve: options.resolveImage }),
    mentionKind("mention", "@", "@", store, sources.people),
    mentionKind("taskLink", "#", "# ", store, sources.tasks),
    mentionKind("docLink", "[[", "📄 ", store, sources.pages),
    Placeholder.configure({ placeholder: options.placeholder ?? "Type / for blocks, @ for people, # for tasks, [[ for pages" }),
    slash,
  ];
}

export function slashItems(onImage: () => void): SuggestItem[] {
  const block = (id: string, label: string, hint: string, run: (e: Editor, r: Range) => void): SuggestItem => ({ id, label, hint, run });
  return [
    block("text", "Text", "Plain paragraph", (e, r) => e.chain().focus().deleteRange(r).setParagraph().run()),
    block("h1", "Heading 1", "Large section title", (e, r) => e.chain().focus().deleteRange(r).setHeading({ level: 1 }).run()),
    block("h2", "Heading 2", "Medium section title", (e, r) => e.chain().focus().deleteRange(r).setHeading({ level: 2 }).run()),
    block("h3", "Heading 3", "Small section title", (e, r) => e.chain().focus().deleteRange(r).setHeading({ level: 3 }).run()),
    block("bullet", "Bulleted list", "Simple list", (e, r) => e.chain().focus().deleteRange(r).toggleBulletList().run()),
    block("ordered", "Numbered list", "Ordered steps", (e, r) => e.chain().focus().deleteRange(r).toggleOrderedList().run()),
    block("todo", "To-do list", "Checkboxes", (e, r) => e.chain().focus().deleteRange(r).toggleTaskList().run()),
    block("quote", "Quote", "Call out a passage", (e, r) => e.chain().focus().deleteRange(r).toggleBlockquote().run()),
    block("code", "Code block", "Monospace snippet", (e, r) => e.chain().focus().deleteRange(r).toggleCodeBlock().run()),
    block("divider", "Divider", "Horizontal rule", (e, r) => e.chain().focus().deleteRange(r).setHorizontalRule().run()),
    block("table", "Table", "3 × 3 grid", (e, r) => e.chain().focus().deleteRange(r).insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run()),
    block("image", "Image", "Upload PNG, JPEG, GIF, WebP", (e, r) => { e.chain().focus().deleteRange(r).run(); onImage(); }),
    block("person", "Mention person", "@name", (e, r) => e.chain().focus().deleteRange(r).insertContent("@").run()),
    block("task", "Link task", "#task", (e, r) => e.chain().focus().deleteRange(r).insertContent("#").run()),
    block("page", "Link page", "[[page", (e, r) => e.chain().focus().deleteRange(r).insertContent("[[").run()),
  ];
}

/** Strip active content before ProseMirror parses pasted HTML into allowlisted nodes. */
export function cleanPastedHtml(html: string) {
  return html.replace(/<(script|style|iframe|object|embed|noscript|template)[\s\S]*?<\/\1>/gi, "").replace(/<(script|iframe|object|embed|meta|link)[^>]*>/gi, "").replace(/\son\w+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, "");
}
