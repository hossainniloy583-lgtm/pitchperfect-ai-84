import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { ChatMarkdown } from "../../components/chat-markdown";
import { dmPeople, fileRejection, groupMessage, mentionOptions, safeChatUrl, unreadDivider, type ChatMessage } from "../chat-ui";

const message = (overrides: Partial<ChatMessage> = {}): ChatMessage => ({ id: "one", org_id: "org", channel_id: "channel", author_id: "alice", author_kind: "user", agent_id: null, body: "hello", mentions: [], parent_id: null, created_at: "2026-10-31T10:00:00Z", edited_at: null, deleted_at: null, ...overrides });
describe("DM people picker", () => {
  const people = [{ user_id: "me", label: "Me", role: "guest", spaceIds: ["client"] }, { user_id: "a", label: "Alice", role: "member", spaceIds: ["client"] }, { user_id: "b", label: "Bob", role: "admin", spaceIds: ["other"] }];
  it("guests see only their client-space peers", () => expect(dmPeople(people, "me", "guest", ["client"]).map(p => p.user_id)).toEqual(["a"]));
  it("guests without a permitted space see nobody", () => expect(dmPeople(people, "me", "guest", [])).toEqual([]));
  it("non-guests can search peers but never themselves", () => expect(dmPeople(people, "me", "member", [], "BO").map(p => p.user_id)).toEqual(["b"]));
});
describe("file rejection reasons", () => {
  it("accepts exactly 25 MB", () => expect(fileRejection({ name: "a.pdf", type: "application/pdf", size: 25 * 1024 * 1024 })).toBeUndefined());
  it("rejects over 25 MB with a size reason", () => expect(fileRejection({ name: "a.pdf", type: "application/pdf", size: 25 * 1024 * 1024 + 1 })).toBe("File exceeds the 25 MB limit."));
  it.each(["a.svg", "a.html", "a.exe"])("blocks %s", name => expect(fileRejection({ name, type: "text/plain", size: 10 })).toContain("blocked"));
  it("rejects mismatched image MIME", () => expect(fileRejection({ name: "a.png", type: "application/pdf", size: 10 })).toContain("does not match"));
  it("rejects empty files", () => expect(fileRejection({ name: "a.pdf", type: "application/pdf", size: 0 })).toContain("Empty"));
});
describe("chat rendering safety", () => {
  it.each(["javascript:alert(1)", " JAVASCRIPT:alert(1)", "data:text/html,<script>alert(1)</script>", "java\nscript:alert(1)", "//example.com", "vbscript:test"])("blocks unsafe URL %s", url => expect(safeChatUrl(url)).toBeUndefined());
  it("allows explicit web and mail URLs", () => { expect(safeChatUrl("https://rover.example/path")).toBe("https://rover.example/path"); expect(safeChatUrl("mailto:team@example.com")).toBe("mailto:team@example.com"); });
  it("does not inject raw HTML or unsafe links", () => {
    const html = renderToStaticMarkup(<ChatMarkdown body={'<img src=x onerror="alert(1)">\n\n<script>alert(1)</script>\n\n[bad](javascript:alert%281%29)\n\n[data](data:text/html,test)\n\n**safe**'} />);
    expect(html).not.toMatch(/<img|<script|onerror=|href="(?:javascript|data):/); expect(html).toContain("<strong>safe</strong>");
  });
});
describe("chat grouping", () => {
  it("groups same author up to five minutes", () => expect(groupMessage(message(), message({ created_at: "2026-10-31T10:05:00Z" }))).toBe(true));
  it("does not group different authors, agents, deleted messages or negative gaps", () => {
    for (const override of [{ author_id: "bob" }, { agent_id: "agent" }, { deleted_at: "2026-10-31T10:01:00Z" }, { created_at: "2026-10-31T09:59:00Z" }, { created_at: "2026-10-31T10:05:01Z" }]) expect(groupMessage(message(), message(override))).toBe(false);
    expect(groupMessage(undefined, message())).toBe(false);
  });
  it("separates days even within five minutes", () => expect(groupMessage(message({ created_at: "2026-10-31T23:59:00" }), message({ created_at: "2026-11-01T00:01:00" }))).toBe(false));
});
describe("unread boundary", () => {
  it("ignores own/deleted/read messages and selects first unread", () => {
    expect(unreadDivider([message(), message({ author_id: "bob", deleted_at: "2026-10-31T10:00:01Z" }), message({ author_id: "bob", created_at: "2026-10-31T10:02:00Z" })], "2026-10-31T10:00:00Z", "alice")).toBe(2);
    expect(unreadDivider([message()], null, "alice")).toBe(-1);
  });
  it("includes unseen foreign messages without a read marker", () => expect(unreadDivider([message({ author_id: "bob" })], null, "alice")).toBe(0));
});
describe("mention candidates", () => {
  const people = [{ user_id: "alice", label: "Alice", role: "member", spaceIds: [] }, { user_id: "bob", label: "Bob", role: "member", spaceIds: [] }];
  it("only returns channel members, case insensitive", () => { expect(mentionOptions("AL", people, ["alice"], false)).toEqual([{ id: "alice", label: "Alice" }]); expect(mentionOptions("bob", people, ["alice"], false)).toEqual([]); });
  it("offers channel/here only when authorized", () => { expect(mentionOptions("here", people, [], false)).toEqual([]); expect(mentionOptions("here", people, [], true)).toEqual([{ id: "here", label: "here" }]); });
  it("caps suggestions at eight", () => expect(mentionOptions("", Array.from({ length: 12 }, (_, i) => ({ user_id: String(i), label: String(i), role: "member", spaceIds: [] })), Array.from({ length: 12 }, (_, i) => String(i)), true)).toHaveLength(8));
});