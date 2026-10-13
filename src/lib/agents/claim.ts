/** Pure helpers for task pickup and approvals (shared by server code and tests). */
export type ClaimableTask = { id: string; status: string; position: number; depends_on: string[] | null; claim_expires_at: string | null };

/** First queued task (or running task with an expired claim) whose dependencies are all finished. */
export function pickNextTask<T extends ClaimableTask>(tasks: T[], doneIds: Set<string>, nowIso: string): T | undefined {
  return [...tasks]
    .sort((a, b) => a.position - b.position)
    .find((t) => {
      const claimable = t.status === "queued" || (t.status === "running" && !!t.claim_expires_at && t.claim_expires_at < nowIso);
      return claimable && (t.depends_on ?? []).every((d) => doneIds.has(d));
    });
}

/** An approval is valid only for the version the user actually saw. */
export function isApprovalCurrent(current: number, seen: number | undefined) {
  return seen === undefined || seen === current;
}
