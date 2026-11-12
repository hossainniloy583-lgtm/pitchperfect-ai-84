import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { API_RESOURCES, apiKeyExpiry, hashOrgApiKey, newOrgApiKey, randomSecret } from "./org-api";
import { WEBHOOK_EVENTS, checkWebhookUrl } from "./org-webhooks";

const orgInput = z.object({ orgId: z.string().uuid() });
const scopes = z.array(z.enum(API_RESOURCES)).min(1).max(4).transform(value => [...new Set(value)]);
const events = z.array(z.enum(WEBHOOK_EVENTS)).min(1).max(5).transform(value => [...new Set(value)]);

type Context = { supabase: any; userId: string }; // eslint-disable-line @typescript-eslint/no-explicit-any
async function ownerAdmin(context: Context, orgId: string) {
  const { data: role, error } = await context.supabase.rpc("workspace_role", { _org: orgId });
  if (error || !["owner", "admin"].includes(role)) throw new Error("Owner or admin required");
  const { enforceRateLimit } = await import("./rate-limit.server");
  await enforceRateLimit(context.userId, "write", undefined, true);
}
async function adminDb() { return (await import("@/integrations/supabase/client.server")).supabaseAdmin; }
async function audit(orgId: string, actorId: string, action: string, targetType: string, targetId: string, metadata: Record<string, string | number | boolean | null> = {}) {
  const admin = await adminDb();
  const { error } = await admin.from("org_audit_events").insert({ org_id: orgId, actor_id: actorId, action, target_type: targetType, target_id: targetId, metadata });
  if (error) throw new Error("Audit recording failed");
}
async function validClient(context: Context, orgId: string, spaceId?: string | null) {
  if (!spaceId) return null;
  const { data } = await context.supabase.from("spaces").select("id").eq("id", spaceId).eq("org_id", orgId).eq("kind", "client").maybeSingle();
  if (!data) throw new Error("Choose a client in this organization");
  return spaceId;
}

export const getDeveloperData = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth]).inputValidator(orgInput).handler(async ({ data, context }) => {
  await ownerAdmin(context, data.orgId);
  const admin = await adminDb();
  const [keys, endpoints, logs, spaces] = await Promise.all([
    admin.from("org_api_keys").select("id,name,space_id,scopes,expires_at,revoked_at,last_used_at,created_at").eq("org_id", data.orgId).order("created_at", { ascending: false }).limit(100),
    admin.from("org_webhook_endpoints").select("id,url,events,consecutive_failures,disabled_at,disabled_reason,created_at").eq("org_id", data.orgId).order("created_at", { ascending: false }).limit(100),
    admin.from("org_webhook_delivery_logs").select("id,event_id,endpoint_id,attempt,status_code,error_code,created_at").eq("org_id", data.orgId).order("created_at", { ascending: false }).limit(100),
    context.supabase.from("spaces").select("id,name").eq("org_id", data.orgId).eq("kind", "client").is("archived_at", null).order("name"),
  ]);
  if (keys.error || endpoints.error || logs.error || spaces.error) throw new Error("Developer settings unavailable");
  const keyIds = (keys.data ?? []).map(key => key.id);
  const usage = keyIds.length ? await admin.from("org_api_key_usage").select("key_id,request_count").in("key_id", keyIds).limit(5000) : { data: [], error: null };
  if (usage.error) throw new Error("API usage unavailable");
  const totals = new Map<string, number>();
  for (const row of usage.data ?? []) totals.set(row.key_id, (totals.get(row.key_id) ?? 0) + row.request_count);
  return { keys: (keys.data ?? []).map(key => ({ ...key, requests: totals.get(key.id) ?? 0 })), endpoints: endpoints.data ?? [], logs: logs.data ?? [], spaces: spaces.data ?? [], resources: API_RESOURCES, events: WEBHOOK_EVENTS };
});

export const createOrgApiKey = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth]).inputValidator(orgInput.extend({ name: z.string().trim().min(1).max(80), spaceId: z.string().uuid().nullable().optional(), scopes, expiresDays: z.number().int().min(1).max(365).optional() })).handler(async ({ data, context }) => {
  await ownerAdmin(context, data.orgId);
  const spaceId = await validClient(context, data.orgId, data.spaceId);
  const secret = newOrgApiKey();
  const admin = await adminDb();
  const { data: key, error } = await admin.from("org_api_keys").insert({ org_id: data.orgId, space_id: spaceId, name: data.name, key_hash: await hashOrgApiKey(secret), scopes: data.scopes, expires_at: apiKeyExpiry(data.expiresDays), created_by: context.userId }).select("id").single();
  if (error || !key) throw new Error("Could not create API key");
  await audit(data.orgId, context.userId, "api_key.created", "api_key", key.id, { scope_count: data.scopes.length, client_restricted: Boolean(spaceId) });
  return { id: key.id, secret };
});

export const revokeOrgApiKey = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth]).inputValidator(orgInput.extend({ keyId: z.string().uuid() })).handler(async ({ data, context }) => {
  await ownerAdmin(context, data.orgId);
  const admin = await adminDb();
  const { data: key, error } = await admin.from("org_api_keys").update({ revoked_at: new Date().toISOString() }).eq("id", data.keyId).eq("org_id", data.orgId).is("revoked_at", null).select("id").maybeSingle();
  if (error) throw new Error("Could not revoke API key");
  if (key) await audit(data.orgId, context.userId, "api_key.revoked", "api_key", key.id);
  return { ok: true };
});

export const createOrgWebhook = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth]).inputValidator(orgInput.extend({ url: z.string().trim().max(2048), events })).handler(async ({ data, context }) => {
  await ownerAdmin(context, data.orgId);
  const checked = checkWebhookUrl(data.url);
  if (!checked.ok) throw new Error(`Unsafe webhook URL: ${checked.reason}`);
  const { dohResolve } = await import("./link-preview.server");
  const { isBlockedAddress } = await import("./link-safety");
  const hostname = new URL(checked.url).hostname;
  if (!/^(\d{1,3}\.){3}\d{1,3}$/.test(hostname) && !hostname.includes(":")) {
    const addresses = await dohResolve(hostname);
    if (!addresses.length || addresses.some(isBlockedAddress)) throw new Error("Unsafe webhook URL: private or unresolved address");
  }
  const serverSecret = process.env["SUPABASE_SERVICE_ROLE_KEY"];
  if (!serverSecret) throw new Error("Webhook encryption is not configured");
  const secret = `rvr_whsec_${randomSecret(32)}`;
  const { sealWebhookSecret } = await import("./org-webhooks.server");
  const admin = await adminDb();
  const { data: endpoint, error } = await admin.from("org_webhook_endpoints").insert({ org_id: data.orgId, url: checked.url, secret_ciphertext: await sealWebhookSecret(secret, serverSecret), events: data.events, created_by: context.userId }).select("id").single();
  if (error || !endpoint) throw new Error("Could not create webhook");
  await audit(data.orgId, context.userId, "webhook.created", "webhook", endpoint.id, { event_count: data.events.length });
  return { id: endpoint.id, secret };
});

export const disableOrgWebhook = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth]).inputValidator(orgInput.extend({ endpointId: z.string().uuid() })).handler(async ({ data, context }) => {
  await ownerAdmin(context, data.orgId);
  const admin = await adminDb();
  const { data: endpoint, error } = await admin.from("org_webhook_endpoints").update({ disabled_at: new Date().toISOString(), disabled_reason: "disabled_by_owner" }).eq("id", data.endpointId).eq("org_id", data.orgId).is("disabled_at", null).select("id").maybeSingle();
  if (error) throw new Error("Could not disable webhook");
  if (endpoint) await audit(data.orgId, context.userId, "webhook.disabled", "webhook", endpoint.id);
  return { ok: true };
});

export const runOrgWebhooks = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth]).inputValidator(orgInput).handler(async ({ data, context }) => {
  await ownerAdmin(context, data.orgId);
  const serverSecret = process.env["SUPABASE_SERVICE_ROLE_KEY"];
  if (!serverSecret) throw new Error("Webhook encryption is not configured");
  const admin = await adminDb();
  const { data: dispatches, error } = await admin.from("org_webhook_dispatches").select("event_id").eq("org_id", data.orgId).is("delivered_at", null).is("failed_at", null).order("next_attempt_at").limit(20);
  if (error) throw new Error("Webhook queue unavailable");
  const { deliverOrgWebhooks } = await import("./org-webhooks.server");
  let delivered = 0, failed = 0;
  for (const row of dispatches ?? []) {
    const result = await deliverOrgWebhooks(admin, serverSecret, { eventId: row.event_id, limit: 1 });
    delivered += result.delivered; failed += result.failed;
  }
  return { delivered, failed };
});
