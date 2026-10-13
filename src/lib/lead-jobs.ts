/** Pure lead-search job rules, shared by server code, the Find Leads page and tests. */
export const JOB_STATUSES = ["queued", "running", "partial", "completed", "failed", "cancelled"] as const;
export type JobStatus = (typeof JOB_STATUSES)[number];

/** Provider deadlines (ms). The whole run is bounded by RUN_BUDGET_MS. */
export const DEADLINES = { plan: 20_000, apollo: 8_000, web: 50_000 } as const;
export const RUN_BUDGET_MS = 75_000;
/** A running job whose worker vanished (closed tab, crash) can be resumed after this. */
export const CLAIM_MS = 90_000;
export const MAX_ATTEMPTS = 3;

export const STAGE_LABELS: Record<string, string> = {
  queued: "Queued",
  planning: "Understanding your request",
  searching_apollo: "Checking the lead database",
  searching_web: "Searching public websites for matching companies",
  saving: "Saving results",
  done: "Done",
};

export function isTerminal(s: string) {
  return s === "completed" || s === "partial" || s === "failed" || s === "cancelled";
}

export type RunnableJob = { status: string; attempts: number; next_attempt_at: string | null; claim_expires_at: string | null };

/** Decide whether a run request may start work now. */
export function runDecision(job: RunnableJob, nowIso: string): "run" | "busy" | "done" | "wait" | "exhausted" {
  if (job.status === "completed" || job.status === "partial" || job.status === "cancelled") return "done";
  if (job.status === "running") return job.claim_expires_at && job.claim_expires_at < nowIso ? "run" : "busy";
  if (job.attempts >= MAX_ATTEMPTS) return "exhausted";
  if (job.next_attempt_at && job.next_attempt_at > nowIso) return "wait";
  return "run"; // queued, or failed and retryable
}

/** Exponential backoff with full jitter: attempt 1 → up to 2s, 2 → up to 4s … capped at 30s. */
export function backoffMs(attempt: number, rand: number = Math.random()) {
  const cap = Math.min(30_000, 1_000 * 2 ** Math.max(1, attempt));
  return Math.round(500 + rand * (cap - 500));
}

/** Errors worth retrying automatically are transient provider issues. */
export function isRetryable(code: string | null | undefined) {
  return code === "rate_limit" || code === "ai" || code === "timeout" || code === "unknown";
}

/**
 * Pull every fully-closed object out of a (possibly truncated) `{"leads":[ ... ` JSON stream.
 * Lets us show first results while the model is still writing, and keep them if it times out.
 */
export function extractCompleteLeads<T = Record<string, unknown>>(text: string): T[] {
  const start = text.indexOf("[", Math.max(0, text.indexOf('"leads"')));
  if (start < 0) return [];
  const out: T[] = [];
  let depth = 0;
  let objStart = -1;
  let inStr = false;
  let esc = false;
  for (let i = start + 1; i < text.length; i++) {
    const c = text[i];
    if (inStr) {
      if (esc) esc = false;
      else if (c === "\\") esc = true;
      else if (c === '"') inStr = false;
      continue;
    }
    if (c === '"') inStr = true;
    else if (c === "{") {
      if (depth === 0) objStart = i;
      depth++;
    } else if (c === "}") {
      depth--;
      if (depth === 0 && objStart >= 0) {
        try {
          out.push(JSON.parse(text.slice(objStart, i + 1)) as T);
        } catch {
          /* malformed object: skip */
        }
        objStart = -1;
      }
    } else if (c === "]" && depth === 0) break;
  }
  return out;
}
