import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import { exchangeHubSpotCode, openToken, revokeHubSpotToken, sealToken, type HubSpotConfig } from "./hubspot-api.server";
import { isMockHubSpotPortal } from "./hubspot";

type Admin = SupabaseClient<Database>;
export async function completeHubSpotOAuth(admin: Admin, code: string, state: string, redirectUri: string, config: HubSpotConfig) {
  if (!config.encryptionKey) throw new Error("HubSpot: not configured (encryption key missing)");
  const stateHash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(state));
  const hash = Array.from(new Uint8Array(stateHash), b => b.toString(16).padStart(2, "0")).join("");
  const { data: saved } = await admin.from("hubspot_oauth_states").update({ used_at: new Date().toISOString() }).eq("state_hash", hash).is("used_at", null).gt("expires_at", new Date().toISOString()).select("org_id,space_id").maybeSingle();
  if (!saved) throw new Error("HubSpot connection expired; start again");
  const tokens = await exchangeHubSpotCode(code, redirectUri, config);
  const { error } = await admin.from("hubspot_credentials").upsert({ org_id: saved.org_id, space_id: saved.space_id, access_token: await sealToken(tokens.access_token, config.encryptionKey), refresh_token: await sealToken(tokens.refresh_token, config.encryptionKey), expires_at: new Date(Date.now() + tokens.expires_in * 1000).toISOString(), updated_at: new Date().toISOString() });
  if (error) throw error;
  await admin.from("hubspot_connections").upsert({ org_id: saved.org_id, space_id: saved.space_id, status: "connected", sync_enabled: false, portal_id: tokens.hub_id ? String(tokens.hub_id) : null, portal_label: tokens.hub_domain ?? "HubSpot portal", lease_expires_at: null, updated_at: new Date().toISOString() });
}

export async function disconnectHubSpot(admin: Admin, orgId: string, spaceId: string, userId: string, config: HubSpotConfig = {}) {
  const { data: connection } = await admin.from("hubspot_connections").select("portal_id").eq("space_id", spaceId).maybeSingle();
  const { data: credential } = await admin.from("hubspot_credentials").select("refresh_token").eq("space_id", spaceId).maybeSingle();
  const { error } = await admin.from("hubspot_connections").update({ status: "disconnected", sync_enabled: false, lease_expires_at: null, updated_at: new Date().toISOString() }).eq("org_id", orgId).eq("space_id", spaceId);
  if (error) throw error;
  await admin.from("space_activity").insert({ org_id: orgId, space_id: spaceId, actor_id: userId, detail: "HubSpot disconnected" });
  if (credential && !isMockHubSpotPortal(connection?.portal_id)) await revokeHubSpotToken(await openToken(credential.refresh_token, config.encryptionKey), config).catch(() => undefined);
  await admin.from("hubspot_credentials").delete().eq("space_id", spaceId);
}
