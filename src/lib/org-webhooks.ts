import { checkPreviewUrl } from "./link-safety";

export const WEBHOOK_EVENTS = ["client.created", "approval.decided", "report.shared", "meeting.booked", "hubspot.sync.finished"] as const;
export type WebhookEventType = (typeof WEBHOOK_EVENTS)[number];
export const WEBHOOK_MAX_ATTEMPTS = 4;
export const WEBHOOK_DISABLE_FAILURES = 5;
export const WEBHOOK_RETRY_SECONDS = [60, 300, 900] as const;

export function checkWebhookUrl(raw: string): { ok: true; url: string } | { ok: false; reason: string } {
  const checked = checkPreviewUrl(raw);
  if (!checked.ok) return { ok: false, reason: checked.reason };
  if (checked.url.protocol !== "https:") return { ok: false, reason: "https_required" };
  if (checked.url.search || checked.url.hash) return { ok: false, reason: "query_not_allowed" };
  return { ok: true, url: checked.url.toString() };
}

export function webhookCounts(input: Record<string, number> = {}): Record<string, number> {
  const output: Record<string, number> = {};
  for (const [key, value] of Object.entries(input).slice(0, 12)) {
    if (!/^[a-z][a-z0-9_]{0,39}$/.test(key) || !Number.isSafeInteger(value) || value < 0) throw new Error("Webhook counts must be non-negative integers.");
    output[key] = value;
  }
  return output;
}

export function webhookPayload(event: { id: string; event_type: WebhookEventType; org_id: string; space_id: string | null; target_id: string | null; counts: unknown; created_at: string }) {
  return {
    id: event.id,
    type: event.event_type,
    org_id: event.org_id,
    space_id: event.space_id,
    target_id: event.target_id,
    counts: webhookCounts((event.counts ?? {}) as Record<string, number>),
    created_at: event.created_at,
  };
}

export function nextWebhookFailure(attempt: number, consecutiveFailures: number, now = new Date()) {
  const attempts = attempt + 1;
  const failures = Math.min(WEBHOOK_DISABLE_FAILURES, consecutiveFailures + 1);
  const retrySeconds = WEBHOOK_RETRY_SECONDS[Math.min(attempts - 1, WEBHOOK_RETRY_SECONDS.length - 1)]!;
  return {
    attempts,
    consecutiveFailures: failures,
    failed: attempts >= WEBHOOK_MAX_ATTEMPTS,
    disabled: failures >= WEBHOOK_DISABLE_FAILURES,
    nextAttemptAt: new Date(now.getTime() + retrySeconds * 1000).toISOString(),
  };
}
