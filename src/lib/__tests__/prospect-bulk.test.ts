import { describe, expect, it } from "vitest";
import { PROSPECT_BULK_MAX, bulkBatchSize, bulkJobStatus, bulkProgress } from "../prospect-bulk";

describe("durable prospect bulk rules", () => {
  it("caps jobs at 500 and analyzes one item per bounded run", () => {
    expect(PROSPECT_BULK_MAX).toBe(500);
    expect(bulkBatchSize("analyze")).toBe(1);
    expect(bulkBatchSize("tag")).toBe(25);
  });
  it("keeps unfinished work queued and honors cancellation", () => {
    expect(bulkJobStatus({ processed: 4, total: 10, failed: 1, cancelRequested: false })).toBe("queued");
    expect(bulkJobStatus({ processed: 4, total: 10, failed: 1, cancelRequested: true })).toBe("cancelled");
  });
  it("completes partial successes without hiding all-item failure", () => {
    expect(bulkJobStatus({ processed: 10, total: 10, failed: 2, cancelRequested: false })).toBe("completed");
    expect(bulkJobStatus({ processed: 10, total: 10, failed: 10, cancelRequested: false })).toBe("failed");
  });
  it("reports count-only progress", () => {
    expect(bulkProgress({ total: 200, processed: 50, succeeded: 49, failed: 1 })).toEqual({ total: 200, processed: 50, succeeded: 49, failed: 1, percent: 25 });
  });
});
