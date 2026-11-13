import { describe, expect, it } from "vitest";
import { cursorForProspect, decodeProspectCursor, encodeProspectCursor, searchPattern, updateProspectSearch } from "../prospect-list";

const row = {
  id: "4a3b6f2c-a5b6-4a8f-a8ba-812a8f761111",
  created_at: "2026-11-13T06:00:00.000Z",
  business_name: "Café And Co",
  opportunity_score: null,
  last_activity_at: null,
  next_action_due: null,
};

describe("P1 server prospect list", () => {
  it("escapes LIKE wildcards and trims bounded search text", () => {
    expect(searchPattern("  100%_\\ ")).toBe("%100\\%\\_\\\\%");
    expect(searchPattern("   ")).toBeNull();
  });
  it("resets the keyset cursor for every search, filter, sort and view change", () => {
    const filters = ["q", "stage", "priority", "industry", "starred", "minScore", "maxScore", "hasContact", "activityBefore", "activityAfter", "sort", "view", "assignee", "notContacted", "noReplyDays", "tags", "customField", "customValue"];
    for (const filter of filters) {
      expect(updateProspectSearch({ cursor: "page-two", q: "old" }, { [filter]: "new" })["cursor"]).toBeUndefined();
    }
    expect(updateProspectSearch({ cursor: "page-two" }, { cursor: "page-three" }, true)["cursor"]).toBe("page-three");
  });

  it("round-trips a unicode name keyset cursor", () => {
    const cursor = encodeProspectCursor({ v: "café and co", id: row.id });
    expect(decodeProspectCursor(cursor)).toEqual({ v: "café and co", id: row.id });
    expect(decodeProspectCursor("not-a-cursor")).toBeNull();
  });

  it("uses NULL-safe values for every supported sort", () => {
    expect(JSON.parse(decodeURIComponent(cursorForProspect("score", row))).v).toBe("-1");
    expect(JSON.parse(decodeURIComponent(cursorForProspect("activity", row))).v).toBe("1970-01-01T00:00:00+00:00");
    expect(JSON.parse(decodeURIComponent(cursorForProspect("due", row))).v).toBe("infinity");
    expect(JSON.parse(decodeURIComponent(cursorForProspect("name", row))).v).toBe("café and co");
  });

  it("rejects an invalid cursor instead of silently repeating page one", () => {
    expect(decodeProspectCursor(encodeURIComponent(JSON.stringify({ v: "x", id: "not-a-uuid" })))).toBeNull();
  });
});
