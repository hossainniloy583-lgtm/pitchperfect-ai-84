import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { alertState, buildQueue, localDate, safeTimeZone, optedOut as isOptedOut, type QueueItem } from "./desk";

async function admin() {
  return (await import("@/integrations/supabase/client.server")).supabaseAdmin;
}

const domainOf = (w?: string | null) => (w ?? "").toLowerCase().replace(/^https?:\/\//, "").replace(/^www\./, "").split("/")[0] ?? "";

/** Work Desk: factual morning brief + prioritized next-best-action queue with alert suppression. */
export const getDesk = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { timezone?: string } | undefined) => z.object({ timezone: z.string().max(64).optional() }).parse(d ?? {}))
  .handler(async ({ data, context }) => {
    const { supabase: sb, userId } = context;
    const { loadSettings } = await import("./desk.server");
    const db = await admin();
    let settings = await loadSettings(userId);
    // First visit: adopt the browser's time zone if valid (unknown zones fall back to UTC).
    if (data.timezone && settings.timezone === "UTC" && safeTimeZone(data.timezone) !== "UTC") {
      await db.from("desk_settings").upsert({ user_id: userId, timezone: safeTimeZone(data.timezone) }, { onConflict: "user_id", ignoreDuplicates: true });
      settings = await loadSettings(userId);
    }
    const [p, a, m, d, an, s, f, al, mon] = await Promise.all([
      sb.from("prospects").select("id,business_name,status,opportunity_score,updated_at,outcome,website").eq("user_id", userId).is("org_id", null).limit(1000),
      sb.from("prospect_activities").select("prospect_id,kind,due_at,created_at").eq("user_id", userId).is("org_id", null).order("created_at", { ascending: false }).limit(2000),
      sb.from("agent_missions").select("id,prospect_id,title,status,updated_at").eq("user_id", userId).is("org_id", null).in("status", ["needs_input", "paused", "failed"]).limit(100),
      sb.from("deals").select("prospect_id,title,value,currency,outcome,updated_at").eq("user_id", userId).is("org_id", null).limit(500),
      sb.from("analyses").select("prospect_id,created_at").eq("user_id", userId).is("org_id", null).order("created_at", { ascending: false }).limit(2000),
      sb.from("signals").select("id,prospect_id,kind,summary,source_url,checked_at,confidence,status").eq("user_id", userId).is("org_id", null).in("status", ["new", "seen"]).order("checked_at", { ascending: false }).limit(100),
      sb.from("business_facts").select("value,label").eq("user_id", userId).eq("section", "do_not_contact").eq("status", "confirmed").is("forgotten_at", null).limit(200),
      sb.from("desk_alerts").select("alert_key,last_shown_at,snoozed_until,dismissed").eq("user_id", userId).is("org_id", null).limit(2000),
      sb.from("signal_monitors").select("prospect_id,status,last_run_at,next_run_at").eq("user_id", userId).is("org_id", null).limit(1000),
    ]);
    const prospects = p.data ?? [];
    const optedOut = new Set(prospects.filter(x=>isOptedOut(x,f.data??[])).map(x=>x.id));
    const now = new Date().toISOString();
    const queue = buildQueue({ prospects, activities: a.data ?? [], missions: m.data ?? [], deals: d.data ?? [], analyses: an.data ?? [], signals: (s.data ?? []) as never, optedOut }, now);

    const alerts = new Map((al.data ?? []).map((r) => [r.alert_key, r]));
    const visible: QueueItem[] = [];
    const fresh: QueueItem[] = [];
    for (const item of queue) {
      const st = alertState(alerts.get(item.key), now, settings.quiet_days);
      if (st === "hide") continue;
      item.is_new = st === "new";
      if (st === "new") fresh.push(item);
      visible.push(item);
    }
    if (fresh.length) {
      await db.from("desk_alerts").upsert(fresh.map((i) => ({ user_id: userId, alert_key: i.key, kind: i.kind, prospect_id: i.prospect_id, last_shown_at: now })), { onConflict: "user_id,alert_key" });
    }

    // Morning brief: written once per local day, then read back unchanged.
    const today = localDate(now, settings.timezone);
    const counts: Record<string, number> = {};
    for (const i of visible) counts[i.kind] = (counts[i.kind] ?? 0) + 1;
    await db.from("daily_briefs").upsert({ user_id: userId, brief_date: today, timezone: settings.timezone, items: { counts, top: visible.slice(0, 3).map((i) => ({ title: i.title, prospect: i.prospect, why_now: i.why_now, observed_at: i.observed_at, source: i.source.label })), generated_at: now } as never }, { onConflict: "user_id,brief_date", ignoreDuplicates: true });
    const { data: brief } = await sb.from("daily_briefs").select("brief_date,timezone,items,created_at").eq("user_id", userId).eq("brief_date", today).maybeSingle();

    const monitors = mon.data ?? [];
    return {
      settings,
      brief,
      queue: visible.slice(0, 30),
      watched: monitors.filter((x) => x.status === "active").map((x) => x.prospect_id),
      lastCheck: monitors.map((x) => x.last_run_at).filter(Boolean).sort().at(-1) ?? null,
    };
  });

export const saveDeskSettings = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ timezone: z.string().max(64).optional(), paused: z.boolean().optional(), daily_check_budget: z.number().int().min(0).max(200).optional(), monthly_check_budget: z.number().int().min(0).max(5000).optional(), quiet_days: z.number().int().min(1).max(60).optional() }).parse(d))
  .handler(async ({ data, context }) => {
    const db = await admin();
    const clean = Object.fromEntries(Object.entries(data).filter(([, v]) => v !== undefined));
    const patch = { ...clean, ...(data.timezone ? { timezone: safeTimeZone(data.timezone) } : {}), updated_at: new Date().toISOString() };
    const { error } = await db.from("desk_settings").upsert({ user_id: context.userId, ...patch } as never, { onConflict: "user_id" });
    if (error) throw new Error("Could not save settings.");
    return { ok: true };
  });

/** Hide a suggestion: snooze for N days or dismiss for good. */
export const snoozeDeskItem = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ key: z.string().min(3).max(300), kind: z.string().max(40), prospect_id: z.string().uuid(), days: z.number().int().min(0).max(90) }).parse(d))
  .handler(async ({ data, context }) => {
    const db = await admin();
    const until = data.days ? new Date(Date.now() + data.days * 86_400_000).toISOString() : null;
    await db.from("desk_alerts").upsert({ user_id: context.userId, alert_key: data.key, kind: data.kind, prospect_id: data.prospect_id, snoozed_until: until, dismissed: data.days === 0 }, { onConflict: "user_id,alert_key" });
    return { ok: true };
  });

/** User approval to watch (or stop watching) one prospect's website for signals. */
export const setSignalMonitor = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ prospect_id: z.string().uuid(), on: z.boolean() }).parse(d))
  .handler(async ({ data, context }) => {
    const { data: own } = await context.supabase.from("prospects").select("id").eq("id", data.prospect_id).eq("user_id", context.userId).is("org_id", null).maybeSingle();
    if (!own) throw new Error("Prospect not found.");
    const db = await admin();
    if (data.on) {
      await db.from("signal_monitors").upsert({ user_id: context.userId, prospect_id: data.prospect_id, status: "active", approved_at: new Date().toISOString(), next_run_at: new Date().toISOString() }, { onConflict: "user_id,prospect_id" });
    } else {
      await db.from("signal_monitors").update({ status: "cancelled" }).eq("user_id", context.userId).is("org_id", null).eq("prospect_id", data.prospect_id);
    }
    return { ok: true };
  });

/** Mark a signal seen, dismissed or a false positive (the dedupe key keeps it from coming back). */
export const markSignal = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ id: z.string().uuid(), status: z.enum(["seen", "dismissed", "false_positive"]) }).parse(d))
  .handler(async ({ data, context }) => {
    const db = await admin();
    await db.from("signals").update({ status: data.status }).eq("id", data.id).eq("user_id", context.userId).is("org_id", null);
    return { ok: true };
  });

/** Check a watched prospect now. Counts against the daily budget; a second check the same day is a no-op. */
export const checkSignalsNow = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ prospect_id: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    const { data: m } = await context.supabase.from("signal_monitors").select("id,status").eq("user_id", context.userId).is("org_id", null).eq("prospect_id", data.prospect_id).maybeSingle();
    if (!m || m.status !== "active") throw new Error("Turn on watching for this prospect first.");
    const { runMonitor } = await import("./desk.server");
    return runMonitor(m.id);
  });
