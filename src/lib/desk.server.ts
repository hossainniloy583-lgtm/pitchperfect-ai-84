// Server-only signal monitoring. Only checks monitors the user approved; writes with the service role.
// One run per monitor per local day (unique key), bounded by per-account daily/monthly check budgets,
// pause switch and cancellation. Page checks are plain fetches — no AI calls, no credits charged.
import { budgetDecision, detectSignals, localDate, safeTimeZone } from "./desk";
import { applyScope, scopedInsertValues, scopeOfRow } from "./rover-scope";

async function admin() {
  return (await import("@/integrations/supabase/client.server")).supabaseAdmin;
}

export const DEFAULT_SETTINGS = { timezone: "UTC", paused: false, daily_check_budget: 20, monthly_check_budget: 300, quiet_days: 7 };

export async function loadSettings(userId: string) {
  const db = await admin();
  const { data } = await db.from("desk_settings").select("*").eq("user_id", userId).maybeSingle();
  return { ...DEFAULT_SETTINGS, ...(data ?? {}), timezone: safeTimeZone(data?.timezone) };
}

async function usage(userId: string, today: string) {
  const db = await admin();
  const month = today.slice(0, 7);
  const { data } = await db.from("signal_runs").select("run_date,status").eq("user_id", userId).gte("run_date", `${month}-01`).in("status", ["running", "succeeded", "failed"]);
  const rows = data ?? [];
  return { usedToday: rows.filter((r) => r.run_date === today).length, usedMonth: rows.length };
}

export type MonitorResult = { monitor_id: string; outcome: "checked" | "duplicate" | "paused" | "daily_cap" | "monthly_cap" | "no_prospect" | "no_website" | "fetch_failed" | "cancelled"; signals: number };

/** Run one approved monitor. Safe to call twice the same day: the second call is a "duplicate" no-op. */
export async function runMonitor(monitorId: string, nowIso = new Date().toISOString()): Promise<MonitorResult> {
  const db = await admin();
  const { data: m } = await db.from("signal_monitors").select("*").eq("id", monitorId).maybeSingle();
  if (!m || m.status !== "active") return { monitor_id: monitorId, outcome: "cancelled", signals: 0 };
  const s = await loadSettings(m.user_id);
  if (s.agents_paused) return {monitor_id:m.id,outcome:"paused",signals:0};
  const today = localDate(nowIso, s.timezone);
  const nextDay = new Date(Date.parse(nowIso) + 86_400_000).toISOString();
  const decision = budgetDecision({ paused: s.paused, daily: s.daily_check_budget, monthly: s.monthly_check_budget, ...(await usage(m.user_id, today)) });
  if (decision !== "ok") {
    if (decision !== "paused") await db.from("signal_monitors").update({ next_run_at: nextDay }).eq("id", m.id);
    return { monitor_id: m.id, outcome: decision, signals: 0 };
  }

  // A monitor runs in the account it was approved in (client monitors keep their client scope).
  const sc = scopeOfRow(m);
  const { data: p } = await applyScope(db.from("prospects").select("id,website").eq("id", m.prospect_id), sc, m.user_id).maybeSingle();
  if (!p) {
    await db.from("signal_monitors").update({ status: "cancelled" }).eq("id", m.id);
    return { monitor_id: m.id, outcome: "no_prospect", signals: 0 };
  }

  const { data: run, error: runErr } = await db.from("signal_runs").insert({ user_id: m.user_id, monitor_id: m.id, run_date: today, status: "running" }).select("id").maybeSingle();
  if (runErr || !run) return { monitor_id: m.id, outcome: "duplicate", signals: 0 };

  const finish = (status: "succeeded" | "failed" | "skipped" | "cancelled", extra: Record<string, unknown> = {}) =>
    db.from("signal_runs").update({ status, ...extra }).eq("id", run.id);

  if (!p.website) {
    await finish("skipped", { detail: "No website on record" });
    await db.from("signal_monitors").update({ next_run_at: new Date(Date.parse(nowIso) + m.cadence_days * 86_400_000).toISOString() }).eq("id", m.id);
    return { monitor_id: m.id, outcome: "no_website", signals: 0 };
  }

  const { fetchSiteSnapshot } = await import("./scrape.server");
  const url = /^https?:\/\//i.test(p.website) ? p.website : `https://${p.website}`;
  let snap: Awaited<ReturnType<typeof fetchSiteSnapshot>>;
  try {
    snap = await fetchSiteSnapshot(url);
  } catch {
    snap = { ok: false, reason: "Network error" } as typeof snap;
  }
  const checkedAt = new Date().toISOString();
  const sourceUrl = snap.fetchedUrls?.at(-1) ?? url;
  if (!snap.ok || !snap.textSample) {
    await finish("failed", { source_url: sourceUrl, checked_at: checkedAt, detail: (snap.reason ?? "Page could not be read").slice(0, 200) });
    await db.from("signal_monitors").update({ last_run_at: checkedAt, next_run_at: nextDay }).eq("id", m.id);
    return { monitor_id: m.id, outcome: "fetch_failed", signals: 0 };
  }

  // Cancellation during the fetch wins: no signals are written.
  const { data: still } = await db.from("signal_monitors").select("status").eq("id", m.id).maybeSingle();
  if (still?.status !== "active") {
    await finish("cancelled", { source_url: sourceUrl, checked_at: checkedAt });
    return { monitor_id: m.id, outcome: "cancelled", signals: 0 };
  }

  const det = detectSignals(p.id, { hash: m.last_hash, flags: (m.last_flags ?? {}) as Record<string, string | null> }, snap.textSample, m.kinds);
  let written = 0;
  if (det.signals.length) {
    const { data } = await db.from("signals").upsert(
      det.signals.map((sig) => ({ ...scopedInsertValues(sc, m.user_id), prospect_id: p.id, kind: sig.kind, summary: sig.summary, excerpt: sig.excerpt, source_url: sourceUrl, checked_at: checkedAt, confidence: sig.confidence, dedupe_key: sig.dedupe_key })),
      { onConflict: "user_id,dedupe_key", ignoreDuplicates: true },
    ).select("id");
    written = data?.length ?? 0;
  }
  await finish("succeeded", { source_url: sourceUrl, checked_at: checkedAt, detail: `${written} new signal(s)` });
  await db.from("signal_monitors").update({ last_hash: det.hash, last_flags: det.flags, last_run_at: checkedAt, next_run_at: new Date(Date.parse(nowIso) + m.cadence_days * 86_400_000).toISOString() }).eq("id", m.id);
  return { monitor_id: m.id, outcome: "checked", signals: written };
}

/** Scheduler entry: due monitors, small bounded batch. */
export async function runDueMonitors(limit = 25, budgetMs = 40_000) {
  const db = await admin();
  const { data } = await db.from("signal_monitors").select("id").eq("status", "active").lte("next_run_at", new Date().toISOString()).order("next_run_at").limit(limit);
  const started = Date.now();
  const results: MonitorResult[] = [];
  for (const r of data ?? []) {
    if (Date.now() - started > budgetMs) break;
    try {
      results.push(await runMonitor(r.id));
    } catch (e) {
      console.error("[desk-runner] monitor failed", r.id, e);
    }
  }
  return results;
}
