import { describe, expect, it } from "vitest";
import { briefDue, cardHeadline, formatBrief, localParts, mapAgencyStatus, readCard } from "../connect";
import { channelLabel } from "../chat-ui";

describe("shared update cards", () => {
  it("only the allowed fields survive; private fields are dropped before rendering", () => {
    const card = readCard({ type: "pipeline_update", event: "deal_won", owner_id: "11111111-1111-4111-8111-111111111111", prospect_id: "22222222-2222-4222-8222-222222222222", company: "Acme", stage: "Won", notes: "secret", email: "a@b.c", analysis: "x" });
    expect(card).not.toBeNull();
    expect(Object.keys(card ?? {}).sort()).toEqual(["company", "event", "owner_id", "prospect_id", "stage", "type"]);
    expect(cardHeadline(card!)).toBe("Deal won");
    expect(readCard({ type: "something_else" })).toBeNull();
  });
});

describe("daily brief", () => {
  it("follows the user's timezone and the 8:00 brief hour", () => {
    const now = new Date("2031-01-15T06:30:00Z");
    expect(localParts(now, "Asia/Dhaka")).toEqual({ date: "2031-01-15", hour: 12 });
    expect(briefDue(now, "Asia/Dhaka")).toBe(true);
    expect(briefDue(now, "UTC")).toBe(false);
    expect(localParts(now, "America/Los_Angeles").date).toBe("2031-01-14");
    expect(localParts(now, "Not/AZone").date).toBe("2031-01-15");
  });

  it("formats markdown-safe text from the supplied rows only", () => {
    const body = formatBrief({ date: "2031-01-15", dueToday: [{ title: "Ship *it* [now](javascript:x)" }], overdue: [], unreadMentions: 2, nextSteps: [{ name: "Acme", due: "2031-01-15T09:00:00Z" }], approvals: 1 });
    expect(body).toContain("Ship \\*it\\* \\[now\\](javascript:x)");
    expect(body).toContain("**Unread mentions:** 2");
    expect(body).toContain("Acme (due 2031-01-15)");
    expect(body).toContain("Nothing overdue");
  });

  it("labels the Rover DM", () => {
    expect(channelLabel({ id: "c", org_id: "o", space_id: null, name: "rover-abc", kind: "dm", topic: "", archived_at: null, created_by: "u", dm_key: "rover:u", members: [{ user_id: "u", role: "member", notify: "all" }], unread_count: 0, mention_count: 0 }, [], "u")).toBe("Rover");
  });
});

describe("Agency move", () => {
  it("maps old statuses onto space status categories", () => {
    expect(mapAgencyStatus("todo")).toBe("todo");
    expect(mapAgencyStatus("in_progress")).toBe("active");
    expect(mapAgencyStatus("follow_up")).toBe("active");
    expect(mapAgencyStatus("done")).toBe("done");
    expect(mapAgencyStatus("weird")).toBe("todo");
  });
});
