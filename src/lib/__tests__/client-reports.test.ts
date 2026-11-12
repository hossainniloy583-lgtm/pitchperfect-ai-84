import { describe, expect, it } from "vitest";
import { hashReportToken, newReportToken, nextReportDue, reportHighlightInput, reportPeriod } from "../client-reports";
describe("report rules", () => {
  it("tokens contain 32 random bytes and storage hashes are not the token", async () => {
    const token = newReportToken(); expect(token).toMatch(/^[a-f0-9]{64}$/); expect(newReportToken()).not.toBe(token);
    expect(await hashReportToken(token)).not.toBe(token); expect(await hashReportToken(token)).toHaveLength(64);
  });
  it("monthly snapshots use the completed calendar month", () => expect(reportPeriod("month", "2026-11-12")).toEqual({ start: "2026-10-01", end: "2026-11-01" }));
  it("weekly snapshots use the completed Monday-to-Monday week", () => expect(reportPeriod("week", "2026-11-12")).toEqual({ start: "2026-11-02", end: "2026-11-09" }));
  it("weekly schedule is Monday at 08:00 in the chosen timezone", () => expect(nextReportDue("week", "2026-11-12", "Asia/Dhaka")).toBe("2026-11-16T02:00:00.000Z"));
  it("monthly schedule is the first at 08:00", () => expect(nextReportDue("month", "2026-11-12", "UTC")).toBe("2026-12-01T08:00:00.000Z"));
  it("AI input excludes highlights, bodies, meetings and contact details", () => {
    const input = reportHighlightInput({ clientName: "Fixture client", researched: 3, contacted: 2, replies: 1, meetings: 1, pipelineValue: 500, target: 2, targetProgress: 50, highlights: "private@example.invalid secret body", meetingList: [{ company: "SECRET COMPANY", date: "2026-11-01" }] });
    expect(JSON.parse(input)).toEqual({ clientName: "Fixture client", researched: 3, contacted: 2, replies: 1, meetings: 1, pipelineValue: 500, target: 2 }); expect(input).not.toMatch(/SECRET|private@|body/);
  });
});