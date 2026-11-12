import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import { isMockHubSpotPortal, safeHubSpotError, splitContactName } from "./hubspot";
import { openToken, pushHubSpotEntity, refreshHubSpotToken, sealToken, sha256, type HubSpotConfig } from "./hubspot-api.server";
import { assertProspectNotSuppressed, suppressionReason } from "./suppression.server";

type Admin = SupabaseClient<Database>;
type Run = { id: string; orgId: string; spaceId: string };
type Counts = { company_count: number; contact_count: number; deal_count: number; error_count: number; errors: string[] };

async function finish(admin: Admin, run: Run, counts: Counts, failed = false) {
  const status = failed ? "error" : counts.error_count ? "with_errors" : "success";
  await admin.from("hubspot_sync_logs").update({ ...counts, status, finished_at: new Date().toISOString() }).eq("id", run.id);
  await admin.from("hubspot_connections").update({ lease_expires_at: null, updated_at: new Date().toISOString() }).eq("space_id", run.spaceId);
  const { queueOrgWebhookEvent } = await import("./org-webhooks.server");
  await queueOrgWebhookEvent(admin, { orgId: run.orgId, spaceId: run.spaceId, targetId: run.id, type: "hubspot.sync.finished", counts: { companies: counts.company_count, contacts: counts.contact_count, deals: counts.deal_count, errors: counts.error_count } }).catch(() => undefined);
}

export async function syncClaimedHubSpot(admin: Admin, run: Run, config: HubSpotConfig = {}) {
  const counts: Counts = { company_count: 0, contact_count: 0, deal_count: 0, error_count: 0, errors: [] };
  try {
    const { data: connection } = await admin.from("hubspot_connections").select("*").eq("space_id", run.spaceId).single();
    if (!connection || connection.status !== "connected" || !connection.sync_enabled) throw new Error("HubSpot sync is not enabled");
    const { data: credential } = await admin.from("hubspot_credentials").select("*").eq("space_id", run.spaceId).single();
    if (!credential) throw new Error("HubSpot credentials are missing");
    const mock = isMockHubSpotPortal(connection.portal_id);
    let accessToken = mock ? "mock-access" : await openToken(credential.access_token, config.encryptionKey);
    if (!mock && Date.parse(credential.expires_at) < Date.now() + 60_000) {
      const refreshed = await refreshHubSpotToken(await openToken(credential.refresh_token, config.encryptionKey), config);
      accessToken = refreshed.access_token;
      await admin.from("hubspot_credentials").update({ access_token: await sealToken(refreshed.access_token, config.encryptionKey), refresh_token: await sealToken(refreshed.refresh_token, config.encryptionKey), expires_at: new Date(Date.now() + refreshed.expires_in * 1000).toISOString(), updated_at: new Date().toISOString() }).eq("space_id", run.spaceId);
    }
    const [{ data: prospects }, { data: contacts }, { data: deals }, { data: mappings }, { data: existing }] = await Promise.all([
      admin.from("prospects").select("id,business_name,website").eq("org_id", run.orgId).eq("space_id", run.spaceId).limit(100),
      admin.from("contacts").select("id,full_name,email,phone,title").eq("org_id", run.orgId).eq("space_id", run.spaceId).limit(100),
      admin.from("deals").select("id,title,value,outcome,prospect_id").eq("org_id", run.orgId).eq("space_id", run.spaceId).limit(100),
      admin.from("hubspot_sync_mappings").select("outcome,hubspot_stage").eq("space_id", run.spaceId),
      admin.from("hubspot_external_ids").select("entity_kind,local_id,external_id").eq("space_id", run.spaceId),
    ]);
    const external = new Map((existing ?? []).map(row => [`${row.entity_kind}:${row.local_id}`, row.external_id]));
    const stages = new Map((mappings ?? []).map(row => [row.outcome, row.hubspot_stage]));
    const push = async (kind: "company" | "contact" | "deal", localId: string, properties: Record<string, string | number | undefined>) => {
      const old = external.get(`${kind}:${localId}`);
      const id = mock ? old ?? `mock-${kind}-${localId}` : await pushHubSpotEntity(kind, properties, old, accessToken, config);
      external.set(`${kind}:${localId}`, id);
      const hash = await sha256(JSON.stringify(properties));
      const { error } = await admin.from("hubspot_external_ids").upsert({ org_id: run.orgId, space_id: run.spaceId, entity_kind: kind, local_id: localId, external_id: id, payload_hash: hash, synced_at: new Date().toISOString() }, { onConflict: "space_id,entity_kind,local_id" });
      if (error) throw error;
    };
    const scope = { kind: "client" as const, orgId: run.orgId, spaceId: run.spaceId };
    const scopeUser = "00000000-0000-0000-0000-000000000000"; // Org/client matching ignores the user; keep the RPC UUID valid.
    for (const row of prospects ?? []) {
      if (await suppressionReason(admin, scope, scopeUser, { domain: row.website })) continue;
      try { await push("company", row.id, { name: row.business_name, domain: row.website ? new URL(row.website.startsWith("http") ? row.website : `https://${row.website}`).hostname : undefined }); counts.company_count++; }
      catch (e) { counts.error_count++; counts.errors.push(e instanceof Error ? e.message.slice(0, 120) : "Company sync failed"); }
    }
    for (const row of contacts ?? []) {
      if (await suppressionReason(admin, scope, scopeUser, { email: row.email })) continue;
      try { await push("contact", row.id, { ...splitContactName(row.full_name), email: row.email ?? undefined, phone: row.phone ?? undefined, jobtitle: row.title ?? undefined }); counts.contact_count++; }
      catch (e) { counts.error_count++; counts.errors.push(e instanceof Error ? e.message.slice(0, 120) : "Contact sync failed"); }
    }
    for (const row of deals ?? []) {
      if (row.prospect_id) {
        try { await assertProspectNotSuppressed(admin, scope, scopeUser, row.prospect_id); }
        catch (error) { if (error instanceof Error && error.message.startsWith("Suppressed:")) continue; throw error; }
      }
      try {
        const stage = stages.get(row.outcome);
        if (!stage) throw new Error(`No HubSpot stage mapping for ${row.outcome}`);
        await push("deal", row.id, { dealname: row.title, amount: row.value ?? undefined, dealstage: stage }); counts.deal_count++;
      } catch (e) { counts.error_count++; counts.errors.push(e instanceof Error ? e.message.slice(0, 120) : "Deal sync failed"); }
    }
    counts.errors = [...new Set(counts.errors)].slice(0, 10);
    await finish(admin, run, counts);
    return counts;
  } catch (error) {
    counts.error_count++;
    counts.errors = [error instanceof Error ? error.message.slice(0, 120) : safeHubSpotError(500)];
    await finish(admin, run, counts, true);
    throw error;
  }
}

export async function runScheduledHubSpotSyncs(admin: Admin, config: HubSpotConfig = {}) {
  const { data: connections } = await admin.from("hubspot_connections").select("space_id").eq("status", "connected").eq("sync_enabled", true).limit(25);
  let synced = 0, skipped = 0;
  for (const connection of connections ?? []) {
    const { data: run } = await admin.rpc("hubspot_client_command", { _action: "start_scheduled", _data: { spaceId: connection.space_id } });
    if (!run) { skipped++; continue; }
    const typed = run as unknown as Run;
    await syncClaimedHubSpot(admin, typed, config).catch(() => undefined);
    synced++;
  }
  return { synced, skipped };
}
