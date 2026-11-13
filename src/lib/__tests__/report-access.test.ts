import { describe, expect, it } from "vitest";
import { fullReportAnalysisIds } from "../report-access";
import { hasFeature } from "../plans";

const rows = [
  { id: "third", created_at: "2026-11-03T00:00:00Z" },
  { id: "first", created_at: "2026-11-01T00:00:00Z" },
  { id: "fourth", created_at: "2026-11-04T00:00:00Z" },
  { id: "second", created_at: "2026-11-02T00:00:00Z" },
  { id: "last-month", created_at: "2026-10-01T00:00:00Z" },
];

describe("Free report access", () => {
  it("allows exactly the first three analyses in creation order each month", () => {
    expect([...fullReportAnalysisIds("Free", rows, new Date("2026-11-13T00:00:00Z"))].sort()).toEqual(["first", "second", "third"]);
  });
  it("resets the three-full-report allowance in a new month", () => {
    expect(fullReportAnalysisIds("Free", rows, new Date("2026-10-13T00:00:00Z"))).toEqual(new Set(["last-month"]));
  });
  it("keeps paid reports full and makes starring free", () => {
    expect(fullReportAnalysisIds("Starter", rows).size).toBe(rows.length);
    expect(hasFeature("Free", "star_prospects")).toBe(true);
  });
});
