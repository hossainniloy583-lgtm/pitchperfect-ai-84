import { describe, expect, it } from "vitest";
import { topCounts, replyAt, distributionInsight, normalizeCategory, periodContacts, periodFunnel, pluralize, trimTrend, bucketWeekly, contactInfo, delta, funnel, kpis, opportunityMix, weekBuckets, weekStart, type DashProspect } from "../dashboard";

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


describe("consistent contacts", () => {
  it("counts status-contacted records in the KPI and funnel using date fallbacks", () => {
    const rows = [
      { ...p("a", "Contacted", 78), stage_changed_at: "2026-10-09T00:00:00Z" },
      { ...p("b", "Replied", 80, "2026-09-01T00:00:00Z"), updated_at: "2026-10-10T00:00:00Z" },
      { ...p("c", "New", 90), updated_at: "2026-10-10T00:00:00Z" },
    ];
    const start = Date.parse("2026-10-01T00:00:00Z"), end = Date.parse("2026-10-31T00:00:00Z");
    expect(periodContacts(rows, [], start, end).map((i) => i.p.id)).toEqual(["a", "b"]);
    expect(periodFunnel(rows, [], start, end)[3]?.count).toBe(2);
    expect(kpis(rows, periodContacts(rows, [], start, end).length, 1).contacted).toBe(2);
  });
  it("uses the earliest contact activity over fallback dates", () => {
    const row = { ...p("a", "Contacted", 80), updated_at: "2026-10-20T00:00:00Z" };
    const acts = ["2026-10-05T00:00:00Z", "2026-10-02T00:00:00Z"].map((created_at) => ({ prospect_id: "a", kind: "contact", channel: "email", detail: null, created_at }));
    expect(contactInfo(row, acts)).toEqual({ at: "2026-10-02T00:00:00Z", channel: "Email" });
  });
});

describe("grouping and small counts", () => {
  it("preserves country and mass-noun service labels", () => {
    expect(topCounts(["Bangladesh", " bangladesh ", "United Kingdom"], 7, false, false)).toEqual([{ label: "Bangladesh", count: 2 }, { label: "United Kingdom", count: 1 }]);
    expect(normalizeCategory("Social Media Managements")).toBe("Social Media Management");
  });
  it("uses recorded replies rather than later stage dates", () => {
    const row = { ...p("a", "Won", 90), stage_changed_at: "2026-10-20T00:00:00Z" };
    expect(replyAt(row, [{ prospect_id: "a", kind: "reply", channel: "email", detail: null, created_at: "2026-10-05T00:00:00Z" }])).toBe("2026-10-05T00:00:00Z");
  });
  it("merges case and singular/plural variants", () => {
    expect(normalizeCategory(" Restaurant ")).toBe("Restaurants");
    expect(normalizeCategory("restaurants")).toBe("Restaurants");
    expect(normalizeCategory("website design")).toBe(normalizeCategory("Website Designs"));
  });
  it("handles ties and singular quantities", () => {
    expect(distributionInsight(["A", "B", "C", "D", "E"].map((label) => ({ label, count: 1 })), "industry")).toBe("Your 5 prospects are spread across 5 industries.");
    expect(pluralize(1, "prospect")).toBe("1 prospect");
    expect(pluralize(1, "output")).toBe("1 output");
    expect(pluralize(2, "prospect")).toBe("2 prospects");
  });
  it("trims leading empty trend weeks but retains six", () => {
    const rows = Array.from({ length: 10 }, (_, i) => ({ added: i === 8 ? 1 : 0, contacted: 0 }));
    expect(trimTrend(rows)).toHaveLength(6);
  });
});
