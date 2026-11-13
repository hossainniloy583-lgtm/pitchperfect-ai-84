export const PROSPECT_BULK_KINDS = ["analyze", "assign", "tag", "stage", "move", "delete"] as const;
export type ProspectBulkKind = (typeof PROSPECT_BULK_KINDS)[number];
export const PROSPECT_BULK_MAX = 500;
export type BulkJobListItem = {
  id: string; kind: ProspectBulkKind; status: string; total: number; processed: number; succeeded: number; failed: number;
  created_at: string; finished_at: string | null; user_id: string;
};

export function bulkBatchSize(kind: ProspectBulkKind) {
  return kind === "analyze" ? 1 : 25;
}

export function bulkJobStatus(input: { processed: number; total: number; failed: number; cancelRequested: boolean }) {
  if (input.cancelRequested) return "cancelled" as const;
  if (input.processed < input.total) return "queued" as const;
  return input.failed === input.total ? "failed" as const : "completed" as const;
}

export function bulkProgress(job: { total: number; processed: number; succeeded: number; failed: number }) {
  return { ...job, percent: job.total ? Math.min(100, Math.round(job.processed * 100 / job.total)) : 0 };
}
