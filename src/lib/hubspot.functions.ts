import { createServerFn } from "@tanstack/react-start";
import { getRequest } from "@tanstack/react-start/server";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

const scopeSchema = z.object({ orgId: z.string().uuid(), spaceId: z.string().uuid() });
async function manager(context: { supabase: any; userId: string }, data: { orgId: string; spaceId: string }) {
  const { orgGuard } = await import("./agency-clients.functions");
  await orgGuard(context, data.orgId, ["owner", "admin", "manager"]);
}

export const getHubSpotClient = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth]).inputValidator(scopeSchema).handler(async ({ data, context }) => {
  await manager(context, data);
  const [{ data: connection }, { data: mappings }, { data: logs }] = await Promise.all([
    context.supabase.from("hubspot_connections").select("space_id,portal_label,status,sync_enabled,last_scheduled_at").eq("space_id", data.spaceId).maybeSingle(),
    context.supabase.from("hubspot_sync_mappings").select("outcome,hubspot_stage").eq("space_id", data.spaceId),
    context.supabase.from("hubspot_sync_logs").select("id,trigger_kind,status,company_count,contact_count,deal_count,error_count,errors,created_at,finished_at").eq("space_id", data.spaceId).order("created_at", { ascending: false }).limit(10),
  ]);
  return { configured: Boolean(process.env["HUBSPOT_CLIENT_ID"] && process.env["HUBSPOT_CLIENT_SECRET"] && process.env["HUBSPOT_TOKEN_ENCRYPTION_KEY"]), encryptionConfigured: Boolean(process.env["HUBSPOT_TOKEN_ENCRYPTION_KEY"]), connection, mappings: mappings ?? [], logs: logs ?? [] };
});

export const startHubSpotOAuth = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth]).inputValidator(scopeSchema).handler(async ({ data, context }) => {
  await manager(context, data);
  const clientId = process.env["HUBSPOT_CLIENT_ID"], clientSecret = process.env["HUBSPOT_CLIENT_SECRET"];
  if (!clientId || !clientSecret) return { configured: false as const, url: null };
  if (!process.env["HUBSPOT_TOKEN_ENCRYPTION_KEY"]) return { configured: false as const, url: null };
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const raw = new Uint8Array(32); crypto.getRandomValues(raw);
  const state = btoa(Array.from(raw, b => String.fromCharCode(b)).join("")).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(state));
  const stateHash = Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, "0")).join("");
  const { error } = await supabaseAdmin.from("hubspot_oauth_states").insert({ state_hash: stateHash, org_id: data.orgId, space_id: data.spaceId, user_id: context.userId, expires_at: new Date(Date.now() + 10 * 60_000).toISOString() });
  if (error) throw error;
  const origin = new URL(getRequest().url).origin;
  const params = new URLSearchParams({ client_id: clientId, redirect_uri: `${origin}/api/public/hubspot/callback`, scope: "crm.objects.companies.read crm.objects.companies.write crm.objects.contacts.read crm.objects.contacts.write crm.objects.deals.read crm.objects.deals.write", state });
  return { configured: true as const, url: `https://app.hubspot.com/oauth/authorize?${params}` };
});

export const setHubSpotSyncEnabled = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth]).inputValidator(scopeSchema.extend({ enabled: z.boolean() })).handler(async ({ data, context }) => {
  await manager(context, data);
  const { error } = await context.supabase.rpc("hubspot_client_command", { _action: "settings", _data: data }); if (error) throw error; return { ok: true };
});
export const saveHubSpotMapping = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth]).inputValidator(scopeSchema.extend({ outcome: z.string().min(1).max(60), stage: z.string().min(1).max(128) })).handler(async ({ data, context }) => {
  await manager(context, data);
  const { error } = await context.supabase.rpc("hubspot_client_command", { _action: "mapping", _data: data }); if (error) throw error; return { ok: true };
});
export const syncHubSpotNow = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth]).inputValidator(scopeSchema).handler(async ({ data, context }) => {
  await manager(context, data);
  const { data: run, error } = await context.supabase.rpc("hubspot_client_command", { _action: "start", _data: data }); if (error) throw error;
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { syncClaimedHubSpot } = await import("./hubspot-sync.server");
  return syncClaimedHubSpot(supabaseAdmin, run as { id: string; orgId: string; spaceId: string }, { clientId: process.env["HUBSPOT_CLIENT_ID"], clientSecret: process.env["HUBSPOT_CLIENT_SECRET"], encryptionKey: process.env["HUBSPOT_TOKEN_ENCRYPTION_KEY"] });
});
export const disconnectHubSpotClient = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth]).inputValidator(scopeSchema).handler(async ({ data, context }) => {
  await manager(context, data);
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { disconnectHubSpot } = await import("./hubspot-oauth.server");
  await disconnectHubSpot(supabaseAdmin, data.orgId, data.spaceId, context.userId, { clientId: process.env["HUBSPOT_CLIENT_ID"], clientSecret: process.env["HUBSPOT_CLIENT_SECRET"], encryptionKey: process.env["HUBSPOT_TOKEN_ENCRYPTION_KEY"] });
  return { ok: true };
});
