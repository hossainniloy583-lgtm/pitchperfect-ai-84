// Server-only rate limiting. Counts are stored in the database via a
// SECURITY DEFINER function that only the service role may execute, so a
// client cannot read, reset or bypass its own counters.

export class RateLimitError extends Error {
  retryAfter: number;
  constructor(message: string, retryAfter: number) {
    super(message);
    this.name = "RateLimitError";
    this.retryAfter = retryAfter;
  }
}

export type LimitRule = { limit: number; windowSeconds: number };

/** Per-action limits. Tuned to be invisible to normal use, costly to abuse. */
export const LIMITS = {
  telegram_chat: { limit: 30, windowSeconds: 60 * 60 },
  // Expensive AI / external-provider work
  analyze: { limit: 12, windowSeconds: 60 * 5 },
  outreach: { limit: 30, windowSeconds: 60 * 5 },
  lead_search: { limit: 20, windowSeconds: 60 * 5 },
  lead_search_run: { limit: 60, windowSeconds: 60 * 5 },
  lead_reveal: { limit: 30, windowSeconds: 60 * 5 },
  lead_import: { limit: 30, windowSeconds: 60 * 5 },
  agent_mission: { limit: 20, windowSeconds: 60 * 60 },
  agent_chat: { limit: 40, windowSeconds: 60 * 5 },
  // @Rover in workspace chat: per summoner per hour, per organization per day
  rover_summon: { limit: 10, windowSeconds: 60 * 60 },
  rover_summon_org: { limit: 100, windowSeconds: 60 * 60 * 24 },
  agent_tick: { limit: 300, windowSeconds: 60 * 5 },
  // Knowledge library: new sources and Ask questions, per user per hour
  knowledge_source: { limit: 20, windowSeconds: 60 * 60 },
  knowledge_ask: { limit: 30, windowSeconds: 60 * 60 },
  // Team knowledge: publishing to and suggesting for a workspace org, per user per hour
  org_knowledge: { limit: 60, windowSeconds: 60 * 60 },
  agency_brief: { limit: 3, windowSeconds: 60 * 60 * 24 },
  agency_export: { limit: 10, windowSeconds: 60 * 60 },
  // Ordinary authenticated writes
  write: { limit: 120, windowSeconds: 60 },
  heavy_write: { limit: 40, windowSeconds: 60 },
  // Public, unauthenticated
  contact: { limit: 3, windowSeconds: 60 * 15 },
  contact_ip: { limit: 10, windowSeconds: 60 * 60 },
  demo_ip: { limit: 12, windowSeconds: 60 * 60 },
  demo_global: { limit: 300, windowSeconds: 60 * 60 },
} satisfies Record<string, LimitRule>;

export type LimitName = keyof typeof LIMITS;

function friendly(seconds: number) {
  if (seconds < 60) return `${seconds} seconds`;
  const mins = Math.ceil(seconds / 60);
  return `${mins} minute${mins === 1 ? "" : "s"}`;
}

/**
 * Counts one use of `action` for `subject`. Throws RateLimitError when the
 * allowance for the current window is used up. Never blocks the request when
 * the limiter itself is unavailable (fail-open on infrastructure errors only).
 */
export async function enforceRateLimit(
  subject: string,
  action: LimitName,
  message?: string,
  failClosed = false,
): Promise<void> {
  const rule = LIMITS[action];
  try {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data, error } = await supabaseAdmin.rpc("consume_rate_limit", {
      _subject: subject,
      _action: action,
      _limit: rule.limit,
      _window_seconds: rule.windowSeconds,
    });
    if (error) {
      console.error("[rate-limit] check failed", action, error.message);
      if (failClosed) throw new RateLimitError("The demo is temporarily unavailable. Please try again shortly.", 60);
      return;
    }
    const result = data as unknown as { allowed?: boolean; retry_after?: number } | null;
    if (result && result.allowed === false) {
      const retry = Math.max(1, Number(result.retry_after ?? rule.windowSeconds));
      throw new RateLimitError(
        message ?? `Too many requests. Please try again in ${friendly(retry)}.`,
        retry,
      );
    }
  } catch (err) {
    if (err instanceof RateLimitError) throw err;
    console.error("[rate-limit] unavailable", action, err);
    if (failClosed) throw new RateLimitError("The demo is temporarily unavailable. Please try again shortly.", 60);
  }
}

/** Best-effort caller IP for unauthenticated endpoints. */
export function clientIp(request: Request): string {
  const h = request.headers;
  const candidate =
    h.get("cf-connecting-ip") ||
    h.get("x-real-ip") ||
    (h.get("x-forwarded-for") ?? "").split(",")[0]?.trim();
  return candidate && candidate.length > 0 ? candidate : "unknown";
}
