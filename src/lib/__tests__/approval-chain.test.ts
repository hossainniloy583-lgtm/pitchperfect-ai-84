import { describe, expect, it } from "vitest";
import { assertClientDecision, assertManagerDecision, invalidateOnEdit, managerRequired } from "../approval-chain";

describe("client approval chains", () => {
  it("uses independent per-client review settings", () => {
    expect(managerRequired(["outreach"], "outreach")).toBe(true);
    expect(managerRequired(["outreach"], "reports")).toBe(false);
  });
  it("runs manager then client approval in order", () => {
    expect(assertClientDecision(assertManagerDecision({ stage: "manager", actorId: "manager", authorId: "member", role: "manager", decision: "approved" }))).toBe("complete");
    expect(() => assertClientDecision("manager")).toThrow(/first/);
  });
  it("refuses self approval and non-managers", () => {
    expect(() => assertManagerDecision({ stage: "manager", actorId: "member", authorId: "member", role: "manager", decision: "approved" })).toThrow(/own/);
    expect(() => assertManagerDecision({ stage: "manager", actorId: "other", authorId: "member", role: "member", decision: "approved" })).toThrow(/Manager/);
  });
  it("invalidates the chain when the body hash changes", () => {
    expect(invalidateOnEdit("old", "new")).toBe("invalidated");
    expect(invalidateOnEdit("same", "same")).toBeNull();
  });
});
