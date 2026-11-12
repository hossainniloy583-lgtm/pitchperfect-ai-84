import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { z } from "zod";
import { orgGuard } from "./agency-clients.functions";
import { defaultUnitCosts, rebillingCsv, USAGE_KIND_LABELS } from "./agency-a2";
import { quotaFor, type UsageKind } from "./plans";

const uuid = z.string().uuid();
const period = z.string().regex(/^\d{4}-\d{2}$/);
const kinds = z.enum(["analysis", "lead_reveal", "outreach"]);
type Ctx = { supabase: any; userId: string }; // eslint-disable-line @typescript-eslint/no-explicit-any
async function db() { return (await import("@/integrations/supabase/client.server")).supabaseAdmin; }
async function feature(context: Ctx) { const { requireFeature } = await import("./entitlements.server"); await requireFeature(context.supabase, context.userId, "agency_workflow"); }
async function admin(context: Ctx, orgId: string) { await feature(context); return orgGuard(context, orgId, ["owner", "admin"]); }
async function limited(context: Ctx, action: "write" | "agency_export" = "write") { const { enforceRateLimit } = await import("./rate-limit.server"); await enforceRateLimit(context.userId, action, undefined, true); }

export const getAgencyOverview = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((i: unknown) => z.object({ orgId: uuid }).parse(i))
  .handler(async ({ data, context }) => {
    await feature(context as Ctx);
    const { data: overview, error } = await context.supabase.rpc("agency_overview", { _org: data.orgId });
    if (error) throw new Error("Agency overview is unavailable.");
    const result = overview as any; // eslint-disable-line @typescript-eslint/no-explicit-any
    if (!result?.role) return { role: null, clients: [], workload: [] };
    const { ensureUsage } = await import("./usage.server");
    const { getEntitlement } = await import("./entitlements.server");
    const adminDb = await db();
    const [usage, entitlement] = await Promise.all([ensureUsage(result.pool.ownerId), getEntitlement(adminDb, result.pool.ownerId)]);
    return { ...result, pool: { ...result.pool, tier: entitlement.plan, quotas: { analysis: quotaFor(entitlement.plan, "analysis"), lead_reveal: quotaFor(entitlement.plan, "lead_reveal"), outreach: quotaFor(entitlement.plan, "outreach") }, period: usage.billing_period } };
  });

export const saveClientAllowances = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((i: unknown) => z.object({ orgId: uuid, spaceId: uuid, allowances: z.array(z.object({ kind: kinds, monthlyLimit: z.number().int().min(0).max(1000000).nullable(), alertAtPct: z.number().int().min(1).max(100).default(80) })).max(3) }).parse(i))
  .handler(async ({ data, context }) => {
    await admin(context as Ctx, data.orgId); await limited(context as Ctx);
    const { resolveScope } = await import("./rover-scope.server");
    await resolveScope(context as Ctx, { orgId: data.orgId, spaceId: data.spaceId }, "edit");
    const adminDb = await db();
    const rows = data.allowances.map(a => ({ org_id: data.orgId, space_id: data.spaceId, kind: a.kind, monthly_limit: a.monthlyLimit, alert_at_pct: a.alertAtPct, updated_by: context.userId, updated_at: new Date().toISOString() }));
    if (rows.length) {
      const { error } = await adminDb.from("client_allowances").upsert(rows);
      if (error) throw new Error("Could not save client allowances.");
    }
    await adminDb.from("space_activity").insert({ org_id: data.orgId, space_id: data.spaceId, actor_id: context.userId, detail: "Client credit allowances updated" });
    return { ok: true };
  });

export const getClientAllowances = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((i: unknown) => z.object({ orgId: uuid, spaceId: uuid }).parse(i))
  .handler(async ({ data, context }) => {
    await admin(context as Ctx, data.orgId);
    const { data: rows, error } = await context.supabase.from("client_allowances").select("kind,monthly_limit,alert_at_pct").eq("org_id", data.orgId).eq("space_id", data.spaceId);
    if (error) throw new Error("Allowances are unavailable.");
    return rows;
  });

const billingSchema = z.object({ currency: z.string().regex(/^[A-Z]{3}$/), analysis: z.number().min(0).max(100000), lead_reveal: z.number().min(0).max(100000), outreach: z.number().min(0).max(100000) });
async function billingSettings(orgId: string, tier: string) {
  const adminDb = await db();
  const { data } = await adminDb.from("agency_billing_settings").select("*").eq("org_id", orgId).maybeSingle();
  const defaults = defaultUnitCosts(tier);
  return { currency: data?.currency ?? "USD", analysis: data?.analysis_unit_cost ?? defaults.analysis, lead_reveal: data?.lead_reveal_unit_cost ?? defaults.lead_reveal, outreach: data?.outreach_unit_cost ?? defaults.outreach };
}

export const getAgencyBilling = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((i: unknown) => z.object({ orgId: uuid }).parse(i))
  .handler(async ({ data, context }) => {
    await admin(context as Ctx, data.orgId);
    const adminDb = await db();
    const { data: org } = await adminDb.from("orgs").select("created_by").eq("id", data.orgId).single();
    if (!org) throw new Error("Agency not found.");
    const { getEntitlement } = await import("./entitlements.server");
    const ent = await getEntitlement(adminDb, org.created_by);
    const [settings, retainers, overview] = await Promise.all([
      billingSettings(data.orgId, ent.plan),
      adminDb.from("client_retainers").select("space_id,monthly_retainer,currency").eq("org_id", data.orgId),
      context.supabase.rpc("agency_overview", { _org: data.orgId }),
    ]);
    const clients = ((overview.data as any)?.clients ?? []) as any[]; // eslint-disable-line @typescript-eslint/no-explicit-any
    const margins = clients.map(c => {
      const retainer = (retainers.data ?? []).find(r => r.space_id === c.spaceId);
      const cost = (c.credits as { kind: UsageKind; used: number }[]).reduce((sum, u) => sum + u.used * settings[u.kind], 0);
      const value = retainer?.monthly_retainer ?? 0;
      return { spaceId: c.spaceId, name: c.name, retainer: value, cost: Math.round(cost * 100) / 100, margin: Math.round((value - cost) * 100) / 100, currency: retainer?.currency ?? settings.currency };
    });
    return { settings, retainers: retainers.data ?? [], margins, total: margins.reduce((s, m) => s + m.margin, 0) };
  });

export const saveAgencyBilling = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((i: unknown) => z.object({ orgId: uuid, settings: billingSchema, retainers: z.array(z.object({ spaceId: uuid, monthlyRetainer: z.number().min(0).max(100000000).nullable(), currency: z.string().regex(/^[A-Z]{3}$/).nullable() })).max(500) }).parse(i))
  .handler(async ({ data, context }) => {
    await admin(context as Ctx, data.orgId); await limited(context as Ctx);
    const adminDb = await db();
    const { error } = await adminDb.from("agency_billing_settings").upsert({ org_id: data.orgId, currency: data.settings.currency, analysis_unit_cost: data.settings.analysis, lead_reveal_unit_cost: data.settings.lead_reveal, outreach_unit_cost: data.settings.outreach, updated_by: context.userId, updated_at: new Date().toISOString() });
    if (error) throw new Error("Could not save agency costs.");
    for (const retainer of data.retainers) {
      const { error: retainerError } = await adminDb.from("client_retainers").upsert({ org_id: data.orgId, space_id: retainer.spaceId, monthly_retainer: retainer.monthlyRetainer, currency: retainer.currency, updated_by: context.userId, updated_at: new Date().toISOString() });
      if (retainerError) throw new Error("Could not save client retainers.");
    }
    return { ok: true };
  });

export const generateAgencyBriefNow = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((i: unknown) => z.object({ orgId: uuid }).parse(i))
  .handler(async ({ data, context }) => {
    await admin(context as Ctx, data.orgId);
    const { enforceRateLimit } = await import("./rate-limit.server");
    await enforceRateLimit(context.userId, "agency_brief", "You can generate up to 3 agency briefs per day.", true);
    const { generateAgencyWeeklyBrief } = await import("./agency-weekly.server");
    return generateAgencyWeeklyBrief(data.orgId, context.userId);
  });

export const exportRebilling = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((i: unknown) => z.object({ orgId: uuid, spaceId: uuid.optional(), period }).parse(i))
  .handler(async ({ data, context }) => {
    await admin(context as Ctx, data.orgId); await limited(context as Ctx, "agency_export");
    const adminDb = await db();
    const { data: org } = await adminDb.from("orgs").select("created_by").eq("id", data.orgId).single();
    if (!org) throw new Error("Agency not found.");
    const { getEntitlement } = await import("./entitlements.server");
    const ent = await getEntitlement(adminDb, org.created_by);
    const settings = await billingSettings(data.orgId, ent.plan);
    let query = adminDb.from("usage_ledger").select("space_id,kind,quantity").eq("org_id", data.orgId).eq("billing_period", data.period).eq("status", "succeeded").limit(100000);
    if (data.spaceId) query = query.eq("space_id", data.spaceId);
    const [{ data: usage, error }, { data: spaces }] = await Promise.all([query, adminDb.from("spaces").select("id,name").eq("org_id", data.orgId).eq("kind", "client")]);
    if (error) throw new Error("Rebilling data is unavailable.");
    const totals = new Map<string, number>();
    for (const row of usage ?? []) {
      if (!row.space_id || (data.spaceId && row.space_id !== data.spaceId)) continue;
      const key = `${row.space_id}:${row.kind}`;
      totals.set(key, (totals.get(key) ?? 0) + row.quantity);
    }
    const lines = [...totals].map(([key, quantity]) => {
      const [spaceId, kind] = key.split(":") as [string, UsageKind];
      return { period: data.period, client: (spaces ?? []).find(s => s.id === spaceId)?.name ?? "Client", kind, quantity, unitCost: settings[kind], currency: settings.currency };
    }).sort((a, b) => a.client.localeCompare(b.client) || a.kind.localeCompare(b.kind));
    const auditSpace = data.spaceId ?? (spaces ?? [])[0]?.id;
    if (auditSpace) await adminDb.from("space_activity").insert({ org_id: data.orgId, space_id: auditSpace, actor_id: context.userId, detail: `Rebilling CSV exported for ${data.period}: ${lines.length} lines` });
    return { filename: `rover-rebilling-${data.period}.csv`, csv: rebillingCsv(lines), total: lines.reduce((sum, l) => sum + l.quantity * l.unitCost, 0), labels: USAGE_KIND_LABELS };
  });
