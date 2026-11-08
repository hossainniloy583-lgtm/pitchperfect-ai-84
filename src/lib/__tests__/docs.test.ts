import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { buildDocTree, canPlaceDoc, docBodyText, docNodeIds, flattenDocTree, parseDocNotice, validateDocBody, validateDocIcon, validateDocImage, versionDecision, DOC_LIMITS, type DocTreeRow } from "../docs";

const org = "11111111-1111-4111-8111-111111111111";
const otherOrg = "22222222-2222-4222-8222-222222222222";
const doc = (...content: unknown[]) => ({ type: "doc", content });
const text = (t: string, marks?: unknown[]) => ({ type: "text", text: t, ...(marks ? { marks } : {}) });
const check = (body: unknown, allowMentions = true) => () => validateDocBody(body, { orgId: org, allowMentions });

describe("doc body allowlist", () => {
  it("accepts every allowlisted node and mark", () => {
    const id = "33333333-3333-4333-8333-333333333333";
    const body = doc(
      { type: "heading", attrs: { level: 1 }, content: [text("Title")] },
      { type: "paragraph", content: [text("b", [{ type: "bold" }, { type: "italic" }, { type: "underline" }, { type: "strike" }, { type: "code" }]), text("link", [{ type: "link", attrs: { href: "https://example.com", target: "_blank", rel: "noopener noreferrer nofollow", class: null } }]), { type: "hardBreak" }, text("mail", [{ type: "link", attrs: { href: "mailto:a@example.com" } }])] },
      { type: "bulletList", content: [{ type: "listItem", content: [{ type: "paragraph" }] }] },
      { type: "orderedList", attrs: { start: 1, type: null }, content: [{ type: "listItem", content: [{ type: "paragraph" }] }] },
      { type: "taskList", content: [{ type: "taskItem", attrs: { checked: true }, content: [{ type: "paragraph" }] }] },
      { type: "blockquote", content: [{ type: "paragraph" }] }, { type: "codeBlock", attrs: { language: "ts" }, content: [text("x")] }, { type: "horizontalRule" },
      { type: "image", attrs: { src: `${org}/docs/${id}/${id}-a.png`, alt: "a", title: null, width: null, height: null } },
      { type: "table", content: [{ type: "tableRow", content: [{ type: "tableHeader", attrs: { colspan: 1, rowspan: 1, colwidth: null, align: null }, content: [{ type: "paragraph" }] }, { type: "tableCell", attrs: { colspan: 1, rowspan: 1, colwidth: [120], align: "left" }, content: [{ type: "paragraph" }] }] }] },
      { type: "paragraph", content: [{ type: "mention", attrs: { id, label: "Ana", mentionSuggestionChar: "@" } }, { type: "taskLink", attrs: { id, label: "Task" } }, { type: "docLink", attrs: { id, label: "Page" } }] },
    );
    expect(check(body)).not.toThrow();
  });
  it.each([
    ["script", doc({ type: "script", content: [text("alert(1)")] })],
    ["iframe", doc({ type: "iframe", attrs: { src: "https://evil.example" } })],
    ["unknown node", doc({ type: "fancyWidget" })],
    ["unknown attribute", doc({ type: "paragraph", attrs: { style: "color:red" } })],
    ["unknown field", doc({ type: "paragraph", html: "<b>x</b>" })],
    ["heading level 4", doc({ type: "heading", attrs: { level: 4 } })],
    ["javascript link", doc({ type: "paragraph", content: [text("x", [{ type: "link", attrs: { href: "javascript:alert(1)" } }])] })],
    ["mixed-case javascript link", doc({ type: "paragraph", content: [text("x", [{ type: "link", attrs: { href: " JaVaScRiPt:alert(1)" } }])] })],
    ["data link", doc({ type: "paragraph", content: [text("x", [{ type: "link", attrs: { href: "data:text/html,x" } }])] })],
    ["link with onclick", doc({ type: "paragraph", content: [text("x", [{ type: "link", attrs: { href: "https://a.b", onclick: "x()" } }])] })],
    ["unknown mark", doc({ type: "paragraph", content: [text("x", [{ type: "highlight" }])] })],
    ["empty text", doc({ type: "paragraph", content: [text("")] })],
    ["non-doc root", { type: "paragraph" }],
    ["nested doc", doc({ type: "doc" })],
    ["leaf with content", doc({ type: "horizontalRule", content: [text("x")] })],
  ])("rejects %s", (_label, body) => expect(check(body)).toThrow());
  it("requires images to be workspace-files paths in the same org", () => {
    const id = "44444444-4444-4444-8444-444444444444";
    expect(check(doc({ type: "image", attrs: { src: `${otherOrg}/docs/${id}/${id}-a.png` } }))).toThrow(/organization/);
    expect(check(doc({ type: "image", attrs: { src: "https://evil.example/a.png" } }))).toThrow(/organization/);
    expect(check(doc({ type: "image", attrs: { src: `${org}/tasks/${id}/${id}-a.png` } }))).toThrow(/organization/);
    expect(check(doc({ type: "image", attrs: { src: `${org}/docs/${id}/${id}-a.png` } }))).not.toThrow();
  });
  it("rejects mentions in templates and bodies over 500 KB", () => {
    expect(check(doc({ type: "paragraph", content: [{ type: "mention", attrs: { id: org, label: "x" } }] }), false)).toThrow(/templates/);
    const big = doc(...Array.from({ length: 30 }, () => ({ type: "paragraph", content: [text("x".repeat(20000))] })));
    expect(check(big)).toThrow(/500 KB/);
  });
  it("accepts the four built-in templates seeded by the migration", () => {
    const sql = readFileSync(`${process.cwd()}/drizzle/migrations/0051_workspace_space_docs.sql`, "utf8");
    const bodies = [...sql.matchAll(/NULL,'[^']+','(\{"type":"doc".*?\})'::jsonb\)/g)].map(m => JSON.parse(m[1]!));
    expect(bodies).toHaveLength(4);
    for (const body of bodies) expect(() => validateDocBody(body, { orgId: org, allowMentions: false })).not.toThrow();
  });
  it("derives plain text and referenced ids", () => {
    const body = doc({ type: "paragraph", content: [text("Hello"), { type: "taskLink", attrs: { id: org, label: "T" } }] }, { type: "paragraph", content: [text("world")] });
    expect(docBodyText(body as never)).toBe("Hello world");
    expect(docNodeIds(body as never, "taskLink")).toEqual([org]);
  });
});

describe("doc icons and images", () => {
  it("accepts one emoji only", () => {
    expect(validateDocIcon("📄")).toBe("📄");
    expect(validateDocIcon("👩‍💻")).toBe("👩‍💻");
    expect(validateDocIcon("")).toBeNull();
    for (const bad of ["📄📄", "A", "<b>", "ok"]) expect(() => validateDocIcon(bad)).toThrow();
  });
  it("allows only raster images up to 25 MB with matching MIME", () => {
    expect(validateDocImage("My photo.PNG", "image/png", 10)).toBe("My-photo.png");
    expect(() => validateDocImage("x.svg", "image/svg+xml", 10)).toThrow();
    expect(() => validateDocImage("x.png", "image/jpeg", 10)).toThrow();
    expect(() => validateDocImage("x.png", "image/png", DOC_LIMITS.imageBytes + 1)).toThrow();
  });
});

describe("page tree", () => {
  const row = (id: string, parent: string | null, position: number): DocTreeRow => ({ id, parent_id: parent, title: id, icon: null, position, client_visible: false, archived_at: null, updated_at: "" });
  const rows = [row("b", null, 2), row("a", null, 1), row("a1", "a", 1), row("a1x", "a1", 1), row("c", "missing", 0)];
  it("nests and orders pages, keeping orphans as roots", () => {
    const tree = buildDocTree(rows);
    expect(tree.map(n => n.id)).toEqual(["c", "a", "b"]);
    expect(flattenDocTree(tree).map(n => [n.id, n.depth])).toEqual([["c", 1], ["a", 1], ["a1", 2], ["a1x", 3], ["b", 1]]);
    expect(flattenDocTree(tree, new Set()).map(n => n.id)).toEqual(["c", "a", "b"]);
  });
  it("enforces three levels and no cycles", () => {
    expect(canPlaceDoc(rows, null, "a1")).toBe(true);
    expect(canPlaceDoc(rows, null, "a1x")).toBe(false);
    expect(canPlaceDoc(rows, "a", "b")).toBe(false);
    expect(canPlaceDoc(rows, "a1", "b")).toBe(true);
    expect(canPlaceDoc(rows, "a", "a1x")).toBe(false);
  });
});

describe("version throttling", () => {
  const now = Date.parse("2026-11-08T10:00:00Z");
  it("refreshes the newest snapshot inside two minutes and adds one after", () => {
    expect(versionDecision({ created_at: "2026-11-08T09:59:00Z", version: 7 }, now)).toMatchObject({ action: "refresh", version: 7 });
    expect(versionDecision({ created_at: "2026-11-08T09:57:59Z", version: 7 }, now)).toMatchObject({ action: "insert", version: 8 });
    expect(versionDecision({ created_at: "2026-11-08T09:59:00Z", version: 7 }, now, true)).toMatchObject({ action: "insert", version: 8 });
    expect(versionDecision(null, now)).toMatchObject({ action: "insert", version: 1, pruneAtOrBelow: 0 });
  });
  it("keeps the last 50", () => {
    expect(versionDecision({ created_at: "2026-11-08T09:00:00Z", version: 60 }, now)).toEqual({ action: "insert", version: 61, pruneAtOrBelow: 11 });
  });
});

describe("doc notices", () => {
  it("keeps only id fields", () => {
    expect(parseDocNotice({ docId: org, spaceId: otherOrg, body: "secret", title: "x" })).toEqual({ docId: org, spaceId: otherOrg });
    expect(parseDocNotice({ docId: "not-a-uuid" })).toEqual({});
  });
});
