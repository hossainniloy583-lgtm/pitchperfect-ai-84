import { describe, expect, it } from "vitest";
import { expectedMeetings, serviceRiskReasons } from "../agency-sla";

describe("agency service targets", () => {
  it("uses whole expected meetings at the current month pace", () => {
    expect(expectedMeetings(10, 15, 30)).toBe(5);
    expect(expectedMeetings(1, 1, 30)).toBe(0);
    expect(expectedMeetings(null, 15, 30)).toBe(0);
  });
  it("marks overdue replies with the configured hour count", () => {
    expect(serviceRiskReasons({ meetings: 0, meetingTarget: null, expectedMeetings: 0, overdueReplies: 2, replyWithinHours: 24, reportCadence: "week", reportDue: false })).toEqual(["2 replies overdue (24 h target)"]);
  });
  it("combines meeting, reply and report risks from counts only", () => {
    expect(serviceRiskReasons({ meetings: 2, meetingTarget: 10, expectedMeetings: 5, overdueReplies: 1, replyWithinHours: 12, reportCadence: "month", reportDue: true })).toEqual(["2/10 meetings this month; 5 expected by now", "1 reply overdue (12 h target)", "Monthly report overdue"]);
  });
});
