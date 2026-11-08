import { describe, expect, it } from "vitest";
import { activeStatus, channelLevelAllows, displayName, groupInbox, highlightParts, inQuietHours, likePattern, matchesInboxFilter, minutesToTime, parseInboxNotice, sniffImage, snippetAround, timeToMinutes, validateAvatar } from "../inbox";

const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0]);
const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0]);
const gif = new Uint8Array([0x47, 0x49, 0x46, 0x38, 0x39, 0x61, 0, 0]);
const webp = new Uint8Array([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50]);
const svg = new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>');

describe("channel notification levels", () => {
  it("none mutes everything from the channel", () => {
    expect(["mention", "dm", "thread_reply"].map(k => channelLevelAllows("none", k as "mention"))).toEqual([false, false, false]);
  });
  it("mentions lets only @mentions through", () => {
    expect([channelLevelAllows("mentions", "mention"), channelLevelAllows("mentions", "dm"), channelLevelAllows("mentions", "thread_reply")]).toEqual([true, false, false]);
  });
  it("all allows mentions, DMs and thread replies", () => {
    expect([channelLevelAllows("all", "mention"), channelLevelAllows("all", "dm"), channelLevelAllows("all", "thread_reply")]).toEqual([true, true, true]);
  });
});

describe("quiet hours", () => {
  it("handles windows that wrap past midnight (22:00–08:00)", () => {
    expect(inQuietHours(23 * 60, 1320, 480)).toBe(true);
    expect(inQuietHours(7 * 60 + 59, 1320, 480)).toBe(true);
    expect(inQuietHours(8 * 60, 1320, 480)).toBe(false);
    expect(inQuietHours(12 * 60, 1320, 480)).toBe(false);
  });
  it("handles same-day windows and treats equal or missing bounds as off", () => {
    expect(inQuietHours(13 * 60, 12 * 60, 14 * 60)).toBe(true);
    expect(inQuietHours(14 * 60, 12 * 60, 14 * 60)).toBe(false);
    expect(inQuietHours(600, 600, 600)).toBe(false);
    expect(inQuietHours(600, null, null)).toBe(false);
  });
  it("round-trips HH:MM", () => {
    expect(timeToMinutes("22:30")).toBe(1350);
    expect(minutesToTime(1350)).toBe("22:30");
    expect(timeToMinutes("24:00")).toBeNull();
  });
});

describe("inbox grouping and filters", () => {
  it("groups Today / Earlier in the user's timezone, not UTC", () => {
    const now = new Date("2026-11-08T02:00:00Z"); // 08:00 in Dhaka, 21:00 previous day in New York
    const rows = [{ id: "a", created_at: "2026-11-07T20:00:00Z" }, { id: "b", created_at: "2026-11-07T10:00:00Z" }];
    expect(groupInbox(rows, "Asia/Dhaka", now).map(g => [g.label, g.items.map(i => i.id)])).toEqual([["Today", ["a"]], ["Earlier", ["b"]]]);
    expect(groupInbox(rows, "America/New_York", now).map(g => [g.label, g.items.map(i => i.id)])).toEqual([["Today", ["a", "b"]]]);
  });
  it("filters Mentions, Assigned and Unread", () => {
    expect(matchesInboxFilter({ kind: "doc_mention", read_at: "x" }, "mentions")).toBe(true);
    expect(matchesInboxFilter({ kind: "dm", read_at: null }, "mentions")).toBe(false);
    expect(matchesInboxFilter({ kind: "task_due", read_at: "x" }, "assigned")).toBe(true);
    expect(matchesInboxFilter({ kind: "task_comment", read_at: null }, "assigned")).toBe(false);
    expect(matchesInboxFilter({ kind: "task_comment", read_at: null }, "unread")).toBe(true);
    expect(matchesInboxFilter({ kind: "task_comment", read_at: "x" }, "unread")).toBe(false);
  });
  it("accepts only id-only realtime notices", () => {
    expect(parseInboxNotice({ notificationId: "00000000-0000-4000-8000-000000000001", body: "leak" })).toEqual({ notificationId: "00000000-0000-4000-8000-000000000001" });
    expect(parseInboxNotice({ notificationId: "not-an-id" })).toEqual({});
  });
});

describe("search helpers", () => {
  it("escapes LIKE metacharacters and drops the PostgREST * wildcard", () => {
    expect(likePattern("100%")).toBe("%100\\%%");
    expect(likePattern("a_b")).toBe("%a\\_b%");
    expect(likePattern("back\\slash")).toBe("%back\\\\slash%");
    expect(likePattern("a*b")).toBe("%ab%");
    expect(likePattern("x".repeat(150)).length).toBe(102);
  });
  it("splits highlights into text segments without interpreting HTML", () => {
    expect(highlightParts("<b>Zebra</b> zebra", "zebra")).toEqual([{ text: "<b>", match: false }, { text: "Zebra", match: true }, { text: "</b> ", match: false }, { text: "zebra", match: true }]);
    expect(highlightParts("none", "")).toEqual([{ text: "none", match: false }]);
  });
  it("returns a bounded excerpt around the match", () => {
    const text = `${"a ".repeat(200)}needle ${"b ".repeat(200)}`;
    const s = snippetAround(text, "needle", 60);
    expect(s).toContain("needle");
    expect(s.length).toBeLessThanOrEqual(62);
  });
});

describe("avatar validation", () => {
  it("recognises PNG, JPEG, GIF and WebP by their bytes", () => {
    expect([sniffImage(png), sniffImage(jpeg), sniffImage(gif), sniffImage(webp), sniffImage(svg)]).toEqual(["image/png", "image/jpeg", "image/gif", "image/webp", null]);
  });
  it("rejects SVG, mismatched types, empty files and files over 2 MB", () => {
    expect(() => validateAvatar("image/svg+xml", svg)).toThrow(/PNG, JPEG/);
    expect(() => validateAvatar("image/png", svg)).toThrow(/valid image/);
    expect(() => validateAvatar("image/png", jpeg)).toThrow(/valid image/);
    expect(() => validateAvatar("image/png", new Uint8Array())).toThrow(/Choose/);
    const big = new Uint8Array(2 * 1024 * 1024 + 1); big.set(png);
    expect(() => validateAvatar("image/png", big)).toThrow(/2 MB/);
    expect(validateAvatar("image/png", png)).toBe("image/png");
  });
});

describe("profile display", () => {
  it("prefers the display name and only falls back to an email when one is provided", () => {
    expect(displayName({ id: "abcdef123", displayName: "Ada", email: "ada@x.io" })).toBe("Ada");
    expect(displayName({ id: "abcdef123", email: "ada@x.io" })).toBe("ada");
    expect(displayName({ id: "abcdef123", email: null })).toBe("Member abcdef");
  });
  it("hides expired statuses", () => {
    const now = Date.parse("2026-11-08T00:00:00Z");
    expect(activeStatus({ status_emoji: "🌴", status_text: "Away", status_expires_at: "2026-11-07T23:00:00Z" }, now)).toBeNull();
    expect(activeStatus({ status_emoji: "🌴", status_text: "Away", status_expires_at: null }, now)).toEqual({ emoji: "🌴", text: "Away", expiresAt: null });
  });
});
