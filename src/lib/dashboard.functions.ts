import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { resolveAgent, type IdentityOverride } from "@/lib/agents/identity";
import {
  normalizeCategory, periodContacts, periodFunnel, CHANNELS, RANGES, bucketWeekly, contactInfo, funnel, inWindow, isReplied, kpis, opportunityMix, rangeWindow, replyAt, topCounts, weekBuckets, weekStart,
  type DashActivity, type DashProspect, type RangeDays,
} from "@/lib/dashboard";

const DAY = 86_400_000;

export const getDashboardAnalytics = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: { rangeDays: number; workspaceId?: string | null }) => {
    const parsed = z.object({ rangeDays: z.number(), workspaceId: z.string().uuid().nullish() }).parse(input);
    if (!RANGES.includes(parsed.rangeDays as RangeDays)) throw new Error("Unknown range.");
    return { rangeDays: parsed.rangeDays as RangeDays, workspaceId: parsed.workspaceId ?? null };
  })
  .handler(async ({ data, context }) => {
    const { userId } = context;
    // Agency A1b: the Dashboard shows the current account (Personal or one client). Plan usage stays the acting user's.
    const { resolveScope, applyScope } = await import("./rover-scope.server");
    const r = await resolveScope(context, undefined, "read");
    const supabase = context.supabase; // read scope: resolveScope returns this same caller RLS client
    const own = <Q,>(q: Q) => applyScope(q, r.scope, userId);
    if (data.workspaceId && r.scope.kind === "client") throw new Error("Client accounts don't use legacy client workspaces.");
    let pq = own(supabase
      .from("prospects")
      .select("id, created_at, updated_at, status, opportunity_score, stage_changed_at, industry, country, recommended_service"));
    if (data.workspaceId) pq = pq.eq("workspace_id", data.workspaceId);
    const { data: prospectRows, error } = await pq;
    if (error) throw new Error("Could not load your analytics.");
    const prospects = (prospectRows ?? []) as DashProspect[];
    const ids = new Set(prospects.map((p) => p.id));

    const [actsRes, analysesRes, missionsRes, usageRes, identitiesRes] = await Promise.all([
      own(supabase.from("prospect_activities").select("prospect_id, kind, channel, detail, created_at")).in("kind", ["contact", "sent", "outreach", "stage", "reply"]),
      own(supabase.from("analyses").select("prospect_id, created_at")).gte("created_at", new Date(Date.now() - 85 * DAY).toISOString()),
      own(supabase.from("agent_missions").select("id, prospect_id")).neq("kind", "court"),
      context.supabase.from("usage_periods").select("analyses_used, analysis_limit, lead_reveals_used, lead_reveal_limit, outreach_used, billing_period").eq("user_id", userId).eq("billing_period", new Date().toISOString().slice(0, 7)).maybeSingle(),
      context.supabase.from("agent_identity_overrides").select("agent_id,display_name,role_label,enabled").eq("user_id", userId),
    ]);
    if ([actsRes, analysesRes, missionsRes, usageRes, identitiesRes].some((r) => r.error)) throw new Error("Could not load your analytics. Please retry.");
    const acts = ((actsRes.data ?? []) as DashActivity[]).filter((a) => ids.has(a.prospect_id));

    const now = Date.now();
    const earliest = prospects.length ? Math.min(...prospects.map((p) => Date.parse(p.created_at))) : now;
    const { start, end, prevStart } = rangeWindow(data.rangeDays, now, earliest);

    const info = prospects.map((p) => ({ p, contact: contactInfo(p, acts), reply: replyAt(p, acts) }));
    const period = (s: number, e: number) => {
      const cohort = prospects.filter((p) => inWindow(p.created_at, s, e));
      const contacted = periodContacts(prospects, acts, s, e);
      const replied = contacted.filter((i) => isReplied(i.p.status)).length;
      return { cohort, contacted, k: kpis(cohort, contacted.length, replied) };
    };
    const cur = period(start, end);
    const hasEarlier = prevStart != null && prospects.some((p) => Date.parse(p.created_at) < start);
    const prev = hasEarlier && prevStart != null ? period(prevStart, start - 1).k : null;

    const buckets = weekBuckets(start, end);
    const weekly = (() => {
      const added = bucketWeekly(cur.cohort.map((p) => p.created_at), buckets);
      const contacted = bucketWeekly(info.map((i) => (inWindow(i.contact.at, start, end) ? i.contact.at : null)), buckets);
      const replies = bucketWeekly(info.map((i) => (inWindow(i.reply, start, end) ? i.reply : null)), buckets);
      const avgScore = buckets.map((w) => {
        const s = cur.cohort.filter((p) => p.opportunity_score != null && weekStart(Date.parse(p.created_at)) === w).flatMap((p) => p.opportunity_score == null ? [] : [p.opportunity_score]);
        return s.length ? Math.round(s.reduce((a, b) => a + b, 0) / s.length) : null;
      });
      return buckets.map((w, i) => ({ week: new Date(w).toISOString().slice(0, 10), added: added[i] ?? 0, contacted: contacted[i] ?? 0, replies: replies[i] ?? 0, avgScore: avgScore[i] ?? null }));
    })();

    const channelMap = new Map<string, { sent: number; replies: number }>();
    for (const i of cur.contacted) {
      if (!i.contact.channel) continue;
      const c = channelMap.get(i.contact.channel) ?? { sent: 0, replies: 0 };
      c.sent++;
      if (isReplied(i.p.status)) c.replies++;
      channelMap.set(i.contact.channel, c);
    }
    const channels = CHANNELS.filter((c) => channelMap.has(c)).map((c) => ({ channel: c, ...(channelMap.get(c) ?? { sent: 0, replies: 0 }) }));

    const services = (() => {
      const top = topCounts(cur.cohort.map((p) => p.recommended_service), 6, false);
      return top.map((t) => {
        const s = cur.cohort.filter((p) => normalizeCategory(p.recommended_service) === t.label && p.opportunity_score != null).flatMap((p) => p.opportunity_score == null ? [] : [p.opportunity_score]);
        return { ...t, avgScore: s.length ? Math.round(s.reduce((a, b) => a + b, 0) / s.length) : null };
      });
    })();

    // Rover Team work on missions for prospects in this range.
    const cohortIds = new Set(cur.cohort.map((p) => p.id));
    const missionIds = (missionsRes.data ?? []).filter((m) => m.prospect_id != null && cohortIds.has(m.prospect_id)).map((m) => m.id);
    let teamWork = { agents: [] as { agent: string; name: string; tasks: number }[], checked: 0, sentBack: 0 };
    if (missionIds.length) {
      const [tasksRes, artsRes] = await Promise.all([
        own(supabase.from("agent_tasks").select("agent, mission_id")).eq("status", "completed").in("mission_id", missionIds.slice(0, 500)),
        own(supabase.from("agent_artifacts").select("verdict, status")).in("mission_id", missionIds.slice(0, 500)),
      ]);
      const per = new Map<string, number>();
      for (const t of tasksRes.data ?? []) per.set(t.agent, (per.get(t.agent) ?? 0) + 1);
      const arts = artsRes.data ?? [];
      teamWork = {
        agents: [...per.entries()]
          .map(([agent, tasks]) => ({ agent, name: resolveAgent(agent, Object.fromEntries((identitiesRes.data ?? []).map((o) => [o.agent_id, { ...o, avatar_url: null } satisfies IdentityOverride]))).name, tasks }))
          .sort((a, b) => b.tasks - a.tasks),
        checked: arts.filter((a) => a.verdict != null).length,
        sentBack: arts.filter((a) => a.verdict === "REVISION REQUIRED" || a.status === "rejected" || a.status === "revise").length,
      };
    }

    // Activity heatmap: last 12 full weeks ending this week.
    const heatStart = weekStart(now) - 11 * 7 * DAY;
    const days = Array.from({ length: 84 }, (_, i) => ({ date: new Date(heatStart + i * DAY).toISOString().slice(0, 10), created: 0, analyses: 0, contacted: 0, replied: 0 }));
    const bump = (iso: string | null, key: "created" | "analyses" | "contacted" | "replied") => {
      if (!iso) return;
      const i = Math.floor((Date.parse(iso) - heatStart) / DAY);
      const day = days[i];
      if (day) day[key]++;
    };
    prospects.forEach((p) => bump(p.created_at, "created"));
    (analysesRes.data ?? []).filter((a) => ids.has(a.prospect_id)).forEach((a) => bump(a.created_at, "analyses"));
    info.forEach((i) => { bump(i.contact.at, "contacted"); bump(i.reply, "replied"); });

    const unloggedContacted = cur.contacted.filter((i) => !i.contact.channel).length;

    return {
      rangeDays: data.rangeDays,
      kpis: cur.k,
      previous: prev,
      weekly,
      funnel: periodFunnel(prospects, acts, start, end),
      opportunityMix: opportunityMix(cur.cohort),
      channels,
      unloggedContacted,
      industries: topCounts(cur.cohort.map((p) => p.industry), 5, true),
      countries: topCounts(cur.cohort.map((p) => p.country), 7, false, false),
      services,
      teamWork,
      activity: days,
      usage: usageRes.data ?? null,
    };
  });
