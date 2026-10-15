import { describe, expect, it } from "vitest";
import { alertState, budgetDecision, buildQueue, detectSignals, localDate, safeTimeZone, type DeskInput } from "../desk";

const NOW = "2026-10-15T09:00:00.000Z";
const daysAgo = (n: number) => new Date(Date.parse(NOW) - n * 86_400_000).toISOString();
const base = (over: Partial<DeskInput> = {}): DeskInput => ({
  prospects: [
    { id: "p1", business_name: "Acme Dental", status: "Replied", opportunity_score: 82, updated_at: daysAgo(2) },
    { id: "p2", business_name: "Bolt Gym", status: "Ready to Contact", opportunity_score: 88, updated_at: daysAgo(1) },
    { id: "p3", business_name: "Old Cafe", status: "New", opportunity_score: 50, updated_at: daysAgo(60) },
  ],
  activities: [{ prospect_id: "p2", kind: "follow_up", due_at: daysAgo(1), created_at: daysAgo(3) }],
  missions: [{ id: "m1", prospect_id: "p2", title: "Draft proposal", status: "needs_input", updated_at: daysAgo(0.1) }],
  deals: [{ prospect_id: "p2", title: "Website retainer", value: 2000, currency: "GBP", outcome: null, updated_at: daysAgo(20) }],
  analyses: [{ prospect_id: "p2", created_at: daysAgo(2) }],
  signals: [{ id: "s1", prospect_id: "p2", kind: "hiring", summary: "Hiring language appeared", source_url: "https://bolt.example/careers", checked_at: daysAgo(0.5), confidence: "medium", status: "new" }],
  optedOut: new Set(),
  ...over,
});

describe("next-best-action queue", () => {
  it("every suggestion has source, time and value", () => {
    const q = buildQueue(base(), NOW);
    expect(q.length).toBeGreaterThan(4);
    for (const i of q) {
      expect(i.source.label).toBeTruthy();
      expect(Number.isNaN(Date.parse(i.observed_at))).toBe(false);
      expect(i.value).toBeTruthy();
      expect(i.why_now && i.effort && i.review && i.confidence).toBeTruthy();
    }
  });
  it("orders warm replies first and includes each queue kind", () => {
    const kinds = buildQueue(base(), NOW).map((i) => i.kind);
    expect(kinds[0]).toBe("warm_reply");
    for (const k of ["due_follow_up", "blocked_mission", "new_signal", "top_opportunity", "aging_deal", "stale_record"]) expect(kinds).toContain(k);
  });
  it("opted-out prospects get no outreach suggestions", () => {
    const q = buildQueue(base({ optedOut: new Set(["p2"]) }), NOW);
    expect(q.filter((i) => i.prospect_id === "p2").map((i) => i.kind)).toEqual(["blocked_mission"]);
  });
  it("deleted prospects produce nothing (orphan rows ignored)", () => {
    const input = base();
    input.prospects = input.prospects.filter((p) => p.id !== "p2");
    expect(buildQueue(input, NOW).some((i) => i.prospect_id === "p2")).toBe(false);
  });
  it("dismissed/false-positive signals are not suggested", () => {
    const input = base();
    input.signals[0]!.status = "false_positive";
    expect(buildQueue(input, NOW).some((i) => i.kind === "new_signal")).toBe(false);
  });
  it("is deterministic: same input → same keys (stable dedupe)", () => {
    expect(buildQueue(base(), NOW).map((i) => i.key)).toEqual(buildQueue(base(), NOW).map((i) => i.key));
  });
});

describe("alert suppression", () => {
  const row = (shown: string, extra = {}) => ({ alert_key: "k", last_shown_at: shown, snoozed_until: null, dismissed: false, ...extra });
  it("alerts once, then stays quiet inside the quiet period", () => {
    expect(alertState(undefined, NOW, 7)).toBe("new");
    expect(alertState(row(daysAgo(1)), NOW, 7)).toBe("quiet");
    expect(alertState(row(daysAgo(8)), NOW, 7)).toBe("new");
  });
  it("snooze and dismiss hide the item", () => {
    expect(alertState(row(daysAgo(1), { snoozed_until: daysAgo(-2) }), NOW, 7)).toBe("hide");
    expect(alertState(row(daysAgo(30), { dismissed: true }), NOW, 7)).toBe("hide");
    expect(alertState(row(daysAgo(1), { snoozed_until: daysAgo(1) }), NOW, 7)).toBe("quiet");
  });
});

describe("budgets and pause", () => {
  it("pause wins, then monthly, then daily caps", () => {
    expect(budgetDecision({ paused: true, usedToday: 0, usedMonth: 0, daily: 5, monthly: 50 })).toBe("paused");
    expect(budgetDecision({ paused: false, usedToday: 1, usedMonth: 50, daily: 5, monthly: 50 })).toBe("monthly_cap");
    expect(budgetDecision({ paused: false, usedToday: 5, usedMonth: 10, daily: 5, monthly: 50 })).toBe("daily_cap");
    expect(budgetDecision({ paused: false, usedToday: 4, usedMonth: 10, daily: 5, monthly: 50 })).toBe("ok");
  });
});

describe("time zones", () => {
  it("unknown zones fall back to UTC", () => {
    expect(safeTimeZone("Mars/Olympus")).toBe("UTC");
    expect(safeTimeZone(undefined)).toBe("UTC");
    expect(localDate(NOW, "Not/AZone")).toBe("2026-10-15");
  });
  it("local date follows the user's zone (daily run key)", () => {
    expect(localDate("2026-10-15T20:00:00Z", "Asia/Dhaka")).toBe("2026-10-16");
    expect(localDate("2026-10-15T02:00:00Z", "America/Los_Angeles")).toBe("2026-10-14");
  });
});

describe("signal detection", () => {
  const page = "Welcome to Bolt Gym. Open 6am to 10pm. Updated 12 Oct 2026.";
  it("first check is a baseline only", () => {
    expect(detectSignals("p", { hash: null, flags: {} }, page, ["site_change", "hiring"]).signals).toEqual([]);
  });
  it("date/number churn is not a false-positive site change", () => {
    const first = detectSignals("p", { hash: null, flags: {} }, page, ["site_change"]);
    const second = detectSignals("p", { hash: first.hash, flags: first.flags }, page.replace("12 Oct 2026", "14 Nov 2026"), ["site_change"]);
    expect(second.signals).toEqual([]);
  });
  it("new hiring language fires once with a stable dedupe key", () => {
    const first = detectSignals("p", { hash: null, flags: {} }, page, ["hiring"]);
    const text = page + " We're hiring personal trainers for our new studio.";
    const second = detectSignals("p", { hash: first.hash, flags: first.flags }, text, ["hiring"]);
    expect(second.signals.map((s) => s.kind)).toEqual(["hiring"]);
    const third = detectSignals("p", { hash: second.hash, flags: second.flags }, text, ["hiring"]);
    expect(third.signals).toEqual([]);
    expect(detectSignals("p", { hash: first.hash, flags: first.flags }, text, ["hiring"]).signals[0]!.dedupe_key).toBe(second.signals[0]!.dedupe_key);
  });
  it("only requested kinds are reported", () => {
    const first = detectSignals("p", { hash: null, flags: {} }, page, []);
    expect(detectSignals("p", first, page + " We're hiring.", []).signals).toEqual([]);
  });
});
