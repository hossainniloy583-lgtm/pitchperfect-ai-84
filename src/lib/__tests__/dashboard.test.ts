import { describe, expect, it } from "vitest";
import { bucketWeekly, contactInfo, delta, funnel, kpis, opportunityMix, weekBuckets, weekStart, type DashProspect } from "../dashboard";

const p = (id: string, status: string, score: number | null, created = "2026-10-01T10:00:00Z"): DashProspect => ({ id, status, opportunity_score: score, created_at: created });

describe("funnel", () => {
  it("counts cumulatively and treats Lost as reaching Contacted", () => {
    const f = funnel([p("a", "New", null), p("b", "New", 70), p("c", "Lost", 65), p("d", "Won", 90)]);
    expect(f.map((s) => s.count)).toEqual([4, 3, 2, 2, 1, 1, 1]);
  });
});

describe("opportunity mix", () => {
  it("splits at 80 and 60 among analyzed only", () => {
    expect(opportunityMix([p("a", "New", 80), p("b", "New", 79), p("c", "New", 59), p("d", "New", null)])).toEqual({ high: 1, medium: 1, low: 1, avg: 73 });
  });
  it("has no average with no analyzed prospects", () => {
    expect(opportunityMix([p("a", "New", null)]).avg).toBeNull();
  });
});

describe("weekly bucketing", () => {
  it("buckets by Monday UTC weeks", () => {
    expect(new Date(weekStart(Date.parse("2026-10-18T23:00:00Z"))).toISOString()).toBe("2026-10-12T00:00:00.000Z");
    const b = weekBuckets(Date.parse("2026-10-05T00:00:00Z"), Date.parse("2026-10-20T00:00:00Z"));
    expect(b).toHaveLength(3);
    expect(bucketWeekly(["2026-10-06T00:00:00Z", "2026-10-13T00:00:00Z", "2026-10-14T00:00:00Z", null, "2025-01-01T00:00:00Z"], b)).toEqual([1, 2, 0]);
  });
});

describe("deltas and kpis", () => {
  it("returns null without earlier data", () => {
    expect(delta(5, null)).toBeNull();
    expect(delta(5, 3)).toBe(2);
    expect(delta(null, 3)).toBeNull();
  });
  it("computes reply rate only with contacts", () => {
    expect(kpis([], 0, 0).replyRate).toBeNull();
    expect(kpis([], 47, 15).replyRate).toBe(32);
  });
  it("uses the first send activity for contact date and channel", () => {
    const pr = { ...p("a", "Replied", 80), stage_changed_at: "2026-10-09T00:00:00Z" };
    expect(contactInfo(pr, [{ prospect_id: "a", kind: "sent", channel: "whatsapp", detail: null, created_at: "2026-10-03T00:00:00Z" }])).toEqual({ at: "2026-10-03T00:00:00Z", channel: "WhatsApp" });
    expect(contactInfo(pr, [])).toEqual({ at: "2026-10-09T00:00:00Z", channel: null });
  });
});
