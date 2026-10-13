import { describe, expect, it } from "vitest";
import { backoffMs, extractCompleteLeads, isRetryable, runDecision, MAX_ATTEMPTS } from "../lead-jobs";

const base = { status: "queued", attempts: 0, next_attempt_at: null, claim_expires_at: null };
const now = "2026-10-13T12:00:00.000Z";

describe("runDecision", () => {
  it("runs queued jobs", () => expect(runDecision(base, now)).toBe("run"));
  it("blocks a second worker while the claim is live", () =>
    expect(runDecision({ ...base, status: "running", claim_expires_at: "2026-10-13T12:01:00.000Z" }, now)).toBe("busy"));
  it("resumes a running job whose worker vanished", () =>
    expect(runDecision({ ...base, status: "running", claim_expires_at: "2026-10-13T11:59:00.000Z" }, now)).toBe("run"));
  it("never re-runs finished or cancelled jobs (no duplicate work)", () => {
    for (const s of ["completed", "partial", "cancelled"]) expect(runDecision({ ...base, status: s }, now)).toBe("done");
  });
  it("waits for backoff, then retries, then stops", () => {
    expect(runDecision({ ...base, status: "failed", attempts: 1, next_attempt_at: "2026-10-13T12:00:05.000Z" }, now)).toBe("wait");
    expect(runDecision({ ...base, status: "failed", attempts: 1, next_attempt_at: "2026-10-13T11:59:59.000Z" }, now)).toBe("run");
    expect(runDecision({ ...base, status: "failed", attempts: MAX_ATTEMPTS }, now)).toBe("exhausted");
  });
});

describe("backoff", () => {
  it("is jittered and capped", () => {
    expect(backoffMs(1, 0)).toBe(500);
    expect(backoffMs(1, 1)).toBe(2000);
    expect(backoffMs(10, 1)).toBe(30000);
  });
  it("retries only transient errors", () => {
    expect(isRetryable("timeout")).toBe(true);
    expect(isRetryable("ai_credits")).toBe(false);
  });
});

describe("extractCompleteLeads", () => {
  it("returns only finished objects from a truncated stream", () => {
    const t = '{"leads":[{"company_name":"A {x}","city":"M"},{"company_name":"B"},{"company_na';
    expect(extractCompleteLeads(t)).toEqual([{ company_name: "A {x}", city: "M" }, { company_name: "B" }]);
  });
  it("handles fences, empty and malformed output", () => {
    expect(extractCompleteLeads('```json\n{"leads":[]}\n```')).toEqual([]);
    expect(extractCompleteLeads("sorry, no results")).toEqual([]);
    expect(extractCompleteLeads('{"leads":[{"company_name":"A",}, {"company_name":"B"}]}')).toEqual([{ company_name: "B" }]);
  });
});
