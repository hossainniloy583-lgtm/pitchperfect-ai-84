import { describe, expect, it } from "vitest";
import {
  PIPELINE_PHASES,
  phaseForStatus,
  isClosed,
  isGoingCold,
  idleDays,
  dueLabel,
  dueState,
  compareByDue,
  weightedValue,
  pipelineSummary,
  winRate,
  completeNextStepRules,
  nurtureNext,
  stageChangePatch,
} from "../pipeline";

const NOW = new Date("2026-10-22T12:00:00Z").getTime(); // Thursday
const iso = (daysAgo: number) => new Date(NOW - daysAgo * 86_400_000).toISOString();
const inDays = (n: number) => new Date(NOW + n * 86_400_000).toISOString();

describe("server-owned follow-up reset", () => {
  it("resets progression to zero when the status changes", () => {
    expect(stageChangePatch("Contacted", "Replied", NOW)).toEqual({ follow_up_step: 0, stage_changed_at: new Date(NOW).toISOString() });
  });
  it("preserves progression when the status does not change", () => {
    expect(stageChangePatch("Contacted", "Contacted", NOW)).toEqual({});
  });
});

describe("phase grouping", () => {
  it("maps every open status into exactly one phase", () => {
    expect(phaseForStatus("New")?.key).toBe("review");
    expect(phaseForStatus("Reviewed")?.key).toBe("review");
    expect(phaseForStatus("Ready to Contact")?.key).toBe("ready");
    expect(phaseForStatus("Contacted")?.key).toBe("contacted");
    expect(phaseForStatus("Replied")?.key).toBe("replied");
    expect(phaseForStatus("Meeting Booked")?.key).toBe("meeting");
    expect(phaseForStatus("Qualified")?.key).toBe("meeting");
  });
  it("treats Won and Lost as closed, not phases", () => {
    expect(phaseForStatus("Won")).toBeNull();
    expect(phaseForStatus("Lost")).toBeNull();
    expect(isClosed("Won")).toBe(true);
    expect(isClosed("Lost")).toBe(true);
  });
  it("keeps the configured cold limits and win chances", () => {
    expect(PIPELINE_PHASES.map((p) => [p.key, p.coldDays, p.winChance])).toEqual([
      ["review", 7, 0.05],
      ["ready", 3, 0.1],
      ["contacted", 5, 0.15],
      ["replied", 2, 0.35],
      ["meeting", 7, 0.6],
    ]);
  });
});

describe("going cold", () => {
  it("flags idle time past the stage limit", () => {
    const p = { stage_changed_at: iso(10), created_at: iso(20) };
    expect(isGoingCold("Replied", idleDays(p, null, NOW))).toBe(true); // 10 > 2
    expect(isGoingCold("Meeting Booked", idleDays(p, null, NOW))).toBe(true); // 10 > 7
    expect(isGoingCold("New", idleDays(p, null, NOW))).toBe(true); // 10 > 7
    expect(isGoingCold("Contacted", idleDays(p, iso(2), NOW))).toBe(false); // activity 2d ago
  });
  it("never flags closed prospects", () => {
    expect(isGoingCold("Won", 999)).toBe(false);
  });
});

describe("due labels", () => {
  it("labels overdue, today, tomorrow, weekday and date", () => {
    expect(dueLabel(iso(21), NOW)).toBe("Overdue 21d");
    expect(dueLabel(inDays(0), NOW)).toBe("Today");
    expect(dueLabel(inDays(1), NOW)).toBe("Tomorrow");
    expect(dueLabel(inDays(3), NOW)).toBe("Sun");
    expect(dueLabel(inDays(7), NOW)).toBe("Oct 29");
    expect(dueLabel(null, NOW)).toBe("No date");
  });
  it("classifies due state", () => {
    expect(dueState(iso(1), NOW)).toBe("overdue");
    expect(dueState(inDays(0), NOW)).toBe("today");
    expect(dueState(inDays(5), NOW)).toBe("upcoming");
    expect(dueState(null, NOW)).toBe("none");
  });
  it("sorts overdue first and no-date last", () => {
    const rows = [
      { next_action_due: null },
      { next_action_due: inDays(2) },
      { next_action_due: iso(5) },
      { next_action_due: inDays(0) },
    ];
    const sorted = [...rows].sort((a, b) => compareByDue(a, b, NOW));
    expect(sorted[0]!.next_action_due).toBe(iso(5));
    expect(sorted[3]!.next_action_due).toBeNull();
  });
});

describe("weighted value and summary", () => {
  it("weights deal value by stage win chance", () => {
    expect(weightedValue(1200, "Contacted")).toBe(180);
    expect(weightedValue(1000, "Qualified")).toBe(600);
    expect(weightedValue(null, "Contacted")).toBe(0);
    expect(weightedValue(1000, "Won")).toBe(0);
  });
  it("summarizes open deals, action and cold counts", () => {
    const rows = [
      { id: "1", business_name: "A", status: "New", opportunity_score: null, recommended_service: null, next_action: null, next_action_due: iso(2), stage_changed_at: iso(9), created_at: iso(9), deal_value: 1000 },
      { id: "2", business_name: "B", status: "Contacted", opportunity_score: 80, recommended_service: null, next_action: null, next_action_due: inDays(0), stage_changed_at: iso(1), created_at: iso(1), deal_value: null, last_activity_at: iso(1) },
      { id: "3", business_name: "C", status: "Won", opportunity_score: 90, recommended_service: null, next_action: null, next_action_due: null, stage_changed_at: iso(1), created_at: iso(1), deal_value: 5000 },
    ];
    const s = pipelineSummary(rows, NOW);
    expect(s.openCount).toBe(2);
    expect(s.waitingReview).toBe(1);
    expect(s.value).toBe(1000);
    expect(s.weighted).toBe(50);
    expect(s.noValue).toBe(1);
    expect(s.overdue).toBe(1);
    expect(s.today).toBe(1);
    expect(s.cold).toBe(1);
    expect(winRate(rows)).toBe(100);
  });
});

describe("completeNextStep rules", () => {
  it("To review → Ready to Contact with intro email due today", () => {
    const r = completeNextStepRules({ status: "Reviewed", next_action: "Review" }, NOW);
    expect(r.patch).toMatchObject({ status: "Ready to Contact", next_action: "Send intro email", follow_up_step: 0 });
    expect(dueLabel(r.patch!.next_action_due, NOW)).toBe("Today");
  });
  it("Ready to contact → Contacted, logs sent, Follow-up #1 in 3 days", () => {
    const r = completeNextStepRules({ status: "Ready to Contact", next_action: "Send intro email" }, NOW);
    expect(r.patch).toMatchObject({ status: "Contacted", next_action: "Follow-up #1", follow_up_step: 1 });
    expect(r.activity?.kind).toBe("sent");
    expect(dueLabel(r.patch!.next_action_due, NOW)).toBe("Sun");
  });
  it("Contacted steps through the follow-up ladder", () => {
    const s1 = completeNextStepRules({ status: "Contacted", follow_up_step: 1, next_action: "Follow-up #1" }, NOW);
    expect(s1.patch).toMatchObject({ next_action: "Follow-up #2", follow_up_step: 2 });
    const s2 = completeNextStepRules({ status: "Contacted", follow_up_step: 2, next_action: "Follow-up #2" }, NOW);
    expect(s2.patch).toMatchObject({ next_action: "Final follow-up", follow_up_step: 3 });
    const s3 = completeNextStepRules({ status: "Contacted", follow_up_step: 3, next_action: "Final follow-up" }, NOW);
    expect(s3.patch).toMatchObject({ next_action: "No reply yet: close or nurture?", follow_up_step: 4 });
    expect(dueLabel(s3.patch!.next_action_due, NOW)).toBe("Today");
    const s4 = completeNextStepRules({ status: "Contacted", follow_up_step: 4, next_action: "No reply yet" }, NOW);
    expect(s4.kind).toBe("prompt_lost");
  });
  it("Replied → Book a meeting, then Meeting Booked with discovery call", () => {
    const r1 = completeNextStepRules({ status: "Replied", next_action: "Answer reply" }, NOW);
    expect(r1.patch).toMatchObject({ next_action: "Book a meeting" });
    const r2 = completeNextStepRules({ status: "Replied", next_action: "Book a meeting" }, NOW);
    expect(r2.patch).toMatchObject({ status: "Meeting Booked", next_action: "Discovery call" });
  });
  it("Meeting Booked → Qualified with proposal, Qualified → proposal follow-up", () => {
    const r1 = completeNextStepRules({ status: "Meeting Booked", next_action: "Discovery call" }, NOW);
    expect(r1.patch).toMatchObject({ status: "Qualified", next_action: "Send proposal" });
    const r2 = completeNextStepRules({ status: "Qualified", next_action: "Send proposal" }, NOW);
    expect(r2.patch).toMatchObject({ next_action: "Follow up on proposal", follow_up_step: 0 });
  });
  it("nurture schedules a check-in in 30 days", () => {
    const r = nurtureNext(NOW);
    expect(r.patch).toMatchObject({ next_action: "Check in", follow_up_step: 0 });
    expect(dueLabel(r.patch!.next_action_due, NOW)).toBe("Nov 21");
  });
});
