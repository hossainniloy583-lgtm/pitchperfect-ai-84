import { describe, expect, it } from "vitest";
import { builtInViewFilters, canWriteProspectView, noReplyCutoff, viewFiltersSchema } from "../prospect-views";

describe("P1 saved and built-in prospect views", () => {
  it("maps every built-in to its complete filter rule", () => {
    expect(builtInViewFilters("assigned")).toEqual({ assignee: "me", sort: "due" });
    expect(builtInViewFilters("not-contacted")).toEqual({ notContacted: true, sort: "newest" });
    expect(builtInViewFilters("no-reply-7")).toEqual({ noReplyDays: 7, sort: "activity" });
    expect(builtInViewFilters("hot")).toEqual({ minScore: 80, sort: "score" });
    expect(builtInViewFilters("starred")).toEqual({ starred: true, sort: "newest" });
  });

  it("computes the seven-day cutoff with an injected clock", () => {
    expect(noReplyCutoff(7, new Date("2026-11-13T06:00:00Z"))).toBe("2026-11-06T06:00:00.000Z");
    expect(noReplyCutoff(0)).toBeNull();
  });

  it("lets members write only their private views and managers write shared views", () => {
    expect(canWriteProspectView("member", false, "member-1", "member-1")).toBe(true);
    expect(canWriteProspectView("member", false, "member-2", "member-1")).toBe(false);
    expect(canWriteProspectView("member", true, "member-1", "member-1")).toBe(false);
    expect(canWriteProspectView("manager", true, "owner-1", "manager-1")).toBe(true);
  });

  it("stores only allowlisted filters, never account or cursor state", () => {
    expect(() => viewFiltersSchema.parse({ stage: "New", account: "foreign", cursor: "private" })).toThrow();
    expect(viewFiltersSchema.parse({ minScore: 80, sort: "score" })).toEqual({ minScore: 80, sort: "score" });
  });
});
