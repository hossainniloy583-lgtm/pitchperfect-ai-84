import { describe, expect, it } from "vitest";
import { roundRobinAssignments } from "../prospect-assignees";

describe("P1 prospect assignment", () => {
  it("round-robins deterministically across chosen staff in database id order", () => {
    expect(roundRobinAssignments(["c", "a", "b", "d"], ["staff-2", "staff-1"])).toEqual({ a: "staff-2", b: "staff-1", c: "staff-2", d: "staff-1" });
  });
  it("deduplicates ids and uses null for an unassignment pass", () => {
    expect(roundRobinAssignments(["b", "a", "b"], ["staff", "staff"])).toEqual({ a: "staff", b: "staff" });
    expect(roundRobinAssignments(["a"], [])).toEqual({ a: null });
  });
});
