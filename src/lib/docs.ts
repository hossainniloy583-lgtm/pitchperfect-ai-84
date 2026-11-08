/** Client-safe Space Docs helpers. The database (doc_check_node / doc_command) is authoritative; these mirror it for fast feedback and tests. */
import { safeChatUrl } from "./chat-ui";

export const DOC_LIMITS = {
  titleMax: 200, bodyBytes: 512_000, maxDepth: 3, maxNodes: 20_000, maxNesting: 40, textMax: 20_000,
  savesPerMinute: 30, versionWindowMs: 120_000, versionsKept: 50, signedUrlSeconds: 600, imageBytes: 25 * 1024 * 1024,
} as const;

export type DocNode = { type: string; attrs?: Record<string, unknown> | null; content?: DocNode[]; marks?: { type: string; attrs?: Record<string, unknown> | null }[]; text?: string };
export type DocBody = DocNode & { type: "doc" };
export const EMPTY_DOC: DocBody = { type: "doc", content: [] };

const NODE_ATTRS: Record<string, readonly string[]> = {
  doc: [], paragraph: [], heading: ["level"], bulletList: [], orderedList: ["start", "type"], listItem: [], taskList: [], taskItem: ["checked"],
  blockquote: [], codeBlock: ["language"], horizontalRule: [], hardBreak: [], image: ["src", "alt", "title", "width", "height"],
  table: [], tableRow: [], tableHeader: ["colspan", "rowspan", "colwidth", "align"], tableCell: ["colspan", "rowspan", "colwidth", "align"],
  text: [], mention: ["id", "label", "mentionSuggestionChar"], taskLink: ["id", "label", "mentionSuggestionChar"], docLink: ["id", "label", "mentionSuggestionChar"],
};
export const DOC_NODE_TYPES = Object.keys(NODE_ATTRS);
export const DOC_MARK_TYPES = ["bold", "italic", "underline", "strike", "code", "link"] as const;
const LEAVES = new Set(["image", "horizontalRule", "hardBreak", "mention", "taskLink", "docLink"]);
const MENTIONS = new Set(["mention", "taskLink", "docLink"]);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const kind = (v: unknown) => v === null || v === undefined ? "null" : Array.isArray(v) ? "array" : typeof v;

export class DocBodyError extends Error {}
function fail(message: string): never { throw new DocBodyError(message); }

export function docImagePathMatches(path: string, orgId: string) {
  return new RegExp(`^${orgId}/docs/[0-9a-f-]{36}/[0-9a-f-]{36}-[A-Za-z0-9._-]{1,180}$`).test(path);
}

/** Validates editor JSON against the node/mark/attribute allowlist. `orgId` scopes image paths; `allowMentions` is false for templates. */
export function validateDocBody(body: unknown, options: { orgId: string; allowMentions?: boolean }): DocBody {
  if (!isObj(body)) fail("Document body must be editor JSON.");
  if (new TextEncoder().encode(JSON.stringify(body)).length > DOC_LIMITS.bodyBytes) fail("Document is larger than 500 KB.");
  let total = 0;
  const visit = (node: unknown, depth: number) => {
    if (depth > DOC_LIMITS.maxNesting) fail("Document nesting is too deep.");
    if (!isObj(node)) fail("Invalid document node.");
    const type = node["type"];
    if (typeof type !== "string" || !(type in NODE_ATTRS)) fail(`Unsupported document node: ${String(type ?? "unknown").slice(0, 40)}`);
    if ((depth === 0) !== (type === "doc")) fail("Document root must be a doc node.");
    const fields = type === "text" ? ["type", "text", "marks"] : ["type", "attrs", "content"];
    for (const key of Object.keys(node)) if (!fields.includes(key)) fail(`Unsupported document field: ${key.slice(0, 40)}`);
    const attrs = node["attrs"] == null ? {} : node["attrs"];
    if (!isObj(attrs)) fail("Invalid node attributes.");
    for (const [key, value] of Object.entries(attrs)) {
      if (!NODE_ATTRS[type]!.includes(key)) fail(`Unsupported attribute ${key.slice(0, 40)} on ${type}`);
      const k = kind(value);
      if (!["string", "number", "boolean", "null"].includes(k) && !(key === "colwidth" && k === "array")) fail("Invalid attribute value.");
      if (typeof value === "string" && value.length > 500) fail("Attribute value too long.");
    }
    if (type === "heading" && ![1, 2, 3].includes(attrs["level"] as number)) fail("Headings must be level 1 to 3.");
    if (type === "orderedList" && (!["number", "null"].includes(kind(attrs["start"])) || !["1", "a", "A", "i", "I"].includes(String(attrs["type"] ?? "1")))) fail("Invalid ordered list.");
    if (type === "taskItem" && !["boolean", "null"].includes(kind(attrs["checked"]))) fail("Invalid task item.");
    if (type === "codeBlock" && attrs["language"] != null && (typeof attrs["language"] !== "string" || !/^[A-Za-z0-9+#._-]{1,30}$/.test(attrs["language"]))) fail("Invalid code language.");
    if (type === "image") {
      if (typeof attrs["src"] !== "string" || !docImagePathMatches(attrs["src"], options.orgId)) fail("Images must be uploaded workspace files from this organization.");
      if (!["number", "null"].includes(kind(attrs["width"])) || !["number", "null"].includes(kind(attrs["height"])) || !["string", "null"].includes(kind(attrs["alt"])) || !["string", "null"].includes(kind(attrs["title"]))) fail("Invalid image attributes.");
    }
    if (type === "tableCell" || type === "tableHeader") {
      const span = (v: unknown) => v == null || (typeof v === "number" && v >= 1 && v <= 50);
      const widths = attrs["colwidth"];
      if (!span(attrs["colspan"]) || !span(attrs["rowspan"]) || !["left", "center", "right"].includes(String(attrs["align"] ?? "left")) || (Array.isArray(widths) && (widths.length > 50 || widths.some(w => !["number", "null"].includes(kind(w)))))) fail("Invalid table cell.");
    }
    if (MENTIONS.has(type)) {
      if (options.allowMentions === false) fail("Mentions are not allowed in templates.");
      if (typeof attrs["id"] !== "string" || !UUID.test(attrs["id"])) fail("Invalid mention.");
      if (!["string", "null"].includes(kind(attrs["label"])) || String(attrs["label"] ?? "").length > 200) fail("Invalid mention label.");
    }
    if (type === "text") {
      const text = node["text"];
      if (typeof text !== "string" || text.length < 1 || text.length > DOC_LIMITS.textMax) fail("Invalid text node.");
      const marks = node["marks"];
      if (marks !== undefined) {
        if (!Array.isArray(marks) || marks.length > 10) fail("Invalid text marks.");
        for (const mark of marks) {
          if (!isObj(mark) || !(DOC_MARK_TYPES as readonly string[]).includes(String(mark["type"]))) fail(`Unsupported text mark: ${String(isObj(mark) ? mark["type"] : "unknown").slice(0, 40)}`);
          if (Object.keys(mark).some(k => k !== "type" && k !== "attrs")) fail("Unsupported mark field.");
          const markAttrs = mark["attrs"] == null ? {} : mark["attrs"];
          if (!isObj(markAttrs)) fail("Invalid mark attributes.");
          if (mark["type"] !== "link") { if (Object.keys(markAttrs).length) fail("Unsupported mark attributes."); continue; }
          if (Object.entries(markAttrs).some(([k, v]) => !["href", "target", "rel", "class", "title"].includes(k) || !["string", "null"].includes(kind(v)))) fail("Unsupported link attributes.");
          const href = markAttrs["href"];
          // eslint-disable-next-line no-control-regex
          if (typeof href !== "string" || !safeChatUrl(href) || href.trim().length > 2000 || /[\u0000-\u001f\u007f]/.test(href)) fail("Links must use http, https or mailto.");
          if (String(markAttrs["target"] ?? "_blank") !== "_blank" || !/^[a-z ]{0,100}$/.test(String(markAttrs["rel"] ?? "")) || markAttrs["class"] != null || String(markAttrs["title"] ?? "").length > 300) fail("Unsupported link attributes.");
        }
      }
    }
    total += 1;
    if (total > DOC_LIMITS.maxNodes) fail("Document has too many blocks.");
    if ("content" in node) {
      const content = node["content"];
      if (!Array.isArray(content) || content.length > 5000) fail("Invalid node content.");
      if (LEAVES.has(type) && content.length) fail("Leaf nodes cannot have content.");
      for (const child of content) visit(child, depth + 1);
    }
  };
  visit(body, 0);
  return body as DocBody;
}

/** Plain text used for search; mirrors doc_body_text (text nodes joined by spaces). */
export function docBodyText(body: DocNode): string {
  const out: string[] = [];
  const walk = (n: DocNode) => { if (n.type === "text" && typeof n.text === "string") out.push(n.text); n.content?.forEach(walk); };
  walk(body);
  return out.join(" ").slice(0, 200_000);
}
export function docNodeIds(body: DocNode, type: "image" | "mention" | "taskLink" | "docLink") {
  const ids = new Set<string>();
  const walk = (n: DocNode) => { if (n.type === type) { const v = n.attrs?.[type === "image" ? "src" : "id"]; if (typeof v === "string") ids.add(v); } n.content?.forEach(walk); };
  walk(body);
  return [...ids];
}

/** One emoji grapheme (or none). */
export function validateDocIcon(icon: string | null | undefined) {
  const value = (icon ?? "").trim();
  if (!value) return null;
  const graphemes = [...new Intl.Segmenter("en", { granularity: "grapheme" }).segment(value)];
  if (graphemes.length !== 1 || !/\p{Extended_Pictographic}|\p{Regional_Indicator}/u.test(value) || /[A-Za-z0-9<>&"'`\s]/.test(value) || value.length > 16) throw new DocBodyError("Icon must be a single emoji.");
  return value;
}
export function cleanDocTitle(title: string) {
  // eslint-disable-next-line no-control-regex
  const clean = title.replace(/<[^>]*>/g, "").replace(/[\u0001-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f]/g, "").trim();
  if (!clean || clean.length > DOC_LIMITS.titleMax) throw new DocBodyError(`Title must contain 1–${DOC_LIMITS.titleMax} characters.`);
  return clean;
}

const IMAGE_TYPES: Record<string, string> = { png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif", webp: "image/webp", avif: "image/avif" };
/** Returns a storage-safe file name or throws. Mirrors the doc_command upload check. */
export function validateDocImage(name: string, mime: string, size: number) {
  const ext = name.toLowerCase().match(/\.([a-z0-9]+)$/)?.[1];
  if (!ext || IMAGE_TYPES[ext] !== mime) throw new DocBodyError("Images must be PNG, JPEG, GIF, WebP or AVIF.");
  if (!Number.isInteger(size) || size < 1 || size > DOC_LIMITS.imageBytes) throw new DocBodyError("Images must be 25 MB or smaller.");
  const base = name.slice(0, -(ext.length + 1)).normalize("NFKD").replace(/[^a-zA-Z0-9._-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 170) || "image";
  return `${base}.${ext}`;
}

export type DocTreeRow = { id: string; parent_id: string | null; title: string; icon: string | null; position: number; client_visible: boolean; archived_at: string | null; updated_at: string };
export type DocTreeNode<T extends DocTreeRow = DocTreeRow> = T & { depth: number; children: DocTreeNode<T>[] };
/** Builds the nested page tree ordered by (position, id). Orphans (parent hidden by RLS) become roots. */
export function buildDocTree<T extends DocTreeRow>(rows: readonly T[]): DocTreeNode<T>[] {
  const nodes = new Map<string, DocTreeNode<T>>(rows.map(r => [r.id, { ...r, depth: 1, children: [] }]));
  const roots: DocTreeNode<T>[] = [];
  for (const node of nodes.values()) {
    const parent = node.parent_id ? nodes.get(node.parent_id) : undefined;
    (parent ? parent.children : roots).push(node);
  }
  const order = (list: DocTreeNode<T>[], depth: number) => { list.sort((a, b) => Number(a.position) - Number(b.position) || a.id.localeCompare(b.id)); for (const n of list) { n.depth = depth; order(n.children, depth + 1); } };
  order(roots, 1);
  return roots;
}
export function flattenDocTree<T extends DocTreeRow>(tree: DocTreeNode<T>[], expanded?: ReadonlySet<string>): DocTreeNode<T>[] {
  return tree.flatMap(n => [n, ...(!expanded || expanded.has(n.id) ? flattenDocTree(n.children, expanded) : [])]);
}
function subtreeHeight(rows: readonly DocTreeRow[], id: string): number {
  const kids = rows.filter(r => r.parent_id === id);
  return 1 + (kids.length ? Math.max(...kids.map(k => subtreeHeight(rows, k.id))) : 0);
}
function depthOf(rows: readonly DocTreeRow[], id: string | null): number {
  let depth = 0; let current = id; const seen = new Set<string>();
  while (current && !seen.has(current)) { seen.add(current); depth += 1; current = rows.find(r => r.id === current)?.parent_id ?? null; }
  return depth;
}
/** Mirrors doc_guard: no cycles and at most three levels including the moved subtree. */
export function canPlaceDoc(rows: readonly DocTreeRow[], docId: string | null, parentId: string | null) {
  if (parentId && docId) {
    let current: string | null = parentId; const seen = new Set<string>();
    while (current && !seen.has(current)) { if (current === docId) return false; seen.add(current); current = rows.find(r => r.id === current)?.parent_id ?? null; }
  }
  return depthOf(rows, parentId) + (docId ? subtreeHeight(rows, docId) : 1) <= DOC_LIMITS.maxDepth;
}

/** Mirrors doc_after_write: refresh the newest snapshot inside the 2-minute window, otherwise add one and keep the last 50. */
export function versionDecision(latest: { created_at: string; version: number } | null, now = Date.now(), force = false) {
  if (!force && latest && now - Date.parse(latest.created_at) < DOC_LIMITS.versionWindowMs) return { action: "refresh" as const, version: latest.version, pruneAtOrBelow: 0 };
  const version = (latest?.version ?? 0) + 1;
  return { action: "insert" as const, version, pruneAtOrBelow: Math.max(0, version - DOC_LIMITS.versionsKept) };
}

export type DocNotice = { docId?: string; spaceId?: string };
export function parseDocNotice(payload: unknown): DocNotice {
  const p = isObj(payload) ? payload : {};
  const pick = (v: unknown) => (typeof v === "string" && UUID.test(v) ? v : undefined);
  const docId = pick(p["docId"]), spaceId = pick(p["spaceId"]);
  return { ...(docId ? { docId } : {}), ...(spaceId ? { spaceId } : {}) };
}

export const canEditDocs = (role: string) => ["owner", "admin", "manager", "member"].includes(role);
export const canManageDocs = (role: string) => ["owner", "admin", "manager"].includes(role);
