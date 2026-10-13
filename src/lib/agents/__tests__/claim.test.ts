import { describe, expect, it } from "vitest";
import { isApprovalCurrent, pickNextTask } from "../claim";

const now = "2026-10-13T06:00:00.000Z";
const t = (id: string, position: number, status = "queued", depends_on: string[] = [], claim_expires_at: string | null = null) => ({ id, position, status, depends_on, claim_expires_at });

describe("task pickup", () => {
  it("waits for dependencies", () => {
    const tasks = [t("b", 1, "queued", ["a"]), t("a", 2)];
    expect(pickNextTask(tasks, new Set(), now)?.id).toBe("a");
    expect(pickNextTask(tasks, new Set(["a"]), now)?.id).toBe("b");
  });
  it("never picks a task held by a live claim", () => {
    expect(pickNextTask([t("a", 1, "running", [], "2026-10-13T06:05:00.000Z")], new Set(), now)).toBeUndefined();
  });
  it("recovers a task whose claim expired", () => {
    expect(pickNextTask([t("a", 1, "running", [], "2026-10-13T05:55:00.000Z")], new Set(), now)?.id).toBe("a");
  });
});

describe("approval versions", () => {
  it("rejects approvals for older content", () => {
    expect(isApprovalCurrent(2, 1)).toBe(false);
    expect(isApprovalCurrent(2, 2)).toBe(true);
  });
});
