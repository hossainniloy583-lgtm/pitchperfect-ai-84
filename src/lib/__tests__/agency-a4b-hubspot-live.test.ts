import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { disconnectHubSpot } from "../hubspot-oauth.server";
import { runScheduledHubSpotSyncs, syncClaimedHubSpot } from "../hubspot-sync.server";

const sessionPath = `${homedir()}/.cache/lovable-auth/session.json`;
const session = process.env["LOVABLE_BROWSER_SUPABASE_SESSION_JSON"] || (existsSync(sessionPath) ? JSON.stringify(JSON.parse(readFileSync(sessionPath, "utf8")).session) : undefined);
type Db = SupabaseClient<any>; // eslint-disable-line @typescript-eslint/no-explicit-any

describe.skipIf(!session)("agency A4b HubSpot mocked sync (fixtures only)", () => {
  const s = session ? JSON.parse(session) as { access_token: string; user: { id: string } } : null;
  const url = process.env["SUPABASE_URL"]!, key = process.env["SUPABASE_PUBLISHABLE_KEY"]!, adminKey = process.env["SUPABASE_SERVICE_ROLE_KEY"]!;
  const client = createClient(url, key, { auth: { persistSession: false }, global: { headers: { Authorization: `Bearer ${s?.access_token}` } } }) as Db;
  const admin = createClient(url, adminKey, { auth: { persistSession: false } }) as Db;
  const uid = s?.user.id ?? "", tag = `a4bhubspotfixture${Date.now().toString(36)}`, org = crypto.randomUUID(), A = crypto.randomUUID(), B = crypto.randomUUID();
  const pa = crypto.randomUUID(), pb = crypto.randomUUID(), personal = crypto.randomUUID();
  const ok = (r: { error: unknown }) => expect(r.error).toBeNull();

  beforeAll(async () => {
    if (!s) return;
    ok(await admin.from("orgs").insert({ id: org, name: `${tag} agency`, created_by: uid }));
    ok(await admin.from("members").insert({ org_id: org, user_id: uid, email: `${tag}-owner@example.invalid`, role: "owner" }));
    ok(await admin.from("spaces").insert([{ id: A, org_id: org, name: `${tag} A`, kind: "client" }, { id: B, org_id: org, name: `${tag} B`, kind: "client" }]));
    ok(await admin.from("space_members").insert([{ org_id: org, space_id: A, user_id: uid }, { org_id: org, space_id: B, user_id: uid }]));
    ok(await admin.from("prospects").insert([{ id: pa, user_id: uid, org_id: org, space_id: A, business_name: `${tag} Company A`, industry: "Dental", website: "https://a.example.com" }, { id: pb, user_id: uid, org_id: org, space_id: B, business_name: `${tag} Company B`, industry: "Dental", website: "https://b.example.com" }, { id: personal, user_id: uid, business_name: `${tag} Personal`, industry: "Dental" }]));
    ok(await admin.from("contacts").insert([{ org_id: org, space_id: A, user_id: uid, prospect_id: pa, full_name: "Fixture Alice", email: "alice@fixture.example" }, { org_id: org, space_id: B, user_id: uid, prospect_id: pb, full_name: "Fixture Bob", email: "bob@fixture.example" }]));
    ok(await admin.from("deals").insert([{ org_id: org, space_id: A, user_id: uid, prospect_id: pa, title: `${tag} Deal A`, outcome: "open", value: 100 }, { org_id: org, space_id: B, user_id: uid, prospect_id: pb, title: `${tag} Deal B`, outcome: "open", value: 200 }]));
    ok(await admin.from("hubspot_connections").insert([{ org_id: org, space_id: A, portal_id: "mock:a", portal_label: "Mocked client A", status: "connected", sync_enabled: true }, { org_id: org, space_id: B, portal_id: "mock:b", portal_label: "Mocked client B", status: "connected", sync_enabled: true }]));
    ok(await admin.from("hubspot_credentials").insert([{ org_id: org, space_id: A, access_token: "mock-access-a", refresh_token: "mock-refresh-a", expires_at: new Date(Date.now() + 3600_000).toISOString() }, { org_id: org, space_id: B, access_token: "mock-access-b", refresh_token: "mock-refresh-b", expires_at: new Date(Date.now() + 3600_000).toISOString() }]));
    ok(await client.rpc("hubspot_client_command", { _action: "mapping", _data: { orgId: org, spaceId: A, outcome: "open", stage: "stage-a" } }));
  }, 120_000);

  afterAll(async () => {
    if (!s) return;
    await admin.from("prospects").delete().eq("id", personal);
    const { cleanupWorkFixtureOrgs } = await import("./work-test-cleanup");
    await cleanupWorkFixtureOrgs(admin, [org]);
    expect((await admin.from("orgs").select("id").eq("id", org)).data).toEqual([]);
  }, 120_000);

  it("keeps tokens private, pushes only the opted-in client, stays idempotent, and stops after disconnect", async () => {
    expect((await client.from("hubspot_credentials").select("*")).error?.code).toBe("42501");
    const claim = async () => {
      const result = await client.rpc("hubspot_client_command", { _action: "start", _data: { orgId: org, spaceId: A } });
      ok(result); return result.data as { id: string; orgId: string; spaceId: string };
    };
    const first = await syncClaimedHubSpot(admin, await claim());
    expect(first).toMatchObject({ company_count: 1, contact_count: 1, deal_count: 1, error_count: 0 });
    const ids = (await admin.from("hubspot_external_ids").select("space_id,entity_kind,local_id,external_id").eq("org_id", org).order("entity_kind")).data;
    expect(ids).toHaveLength(3); expect(ids!.every((row: { space_id: string }) => row.space_id === A)).toBe(true);
    await syncClaimedHubSpot(admin, await claim());
    const repeated = (await admin.from("hubspot_external_ids").select("space_id,entity_kind,local_id,external_id").eq("org_id", org).order("entity_kind")).data;
    expect(repeated).toEqual(ids);
    const { sha256 } = await import("../hubspot-api.server");
    ok(await admin.from("suppression_entries").insert([
      { user_id: uid, org_id: org, space_id: null, kind: "domain", value_hash: await sha256("a.example.com"), display: "a.example.com", created_by: uid },
      { user_id: uid, org_id: org, space_id: A, kind: "email", value_hash: await sha256("alice@fixture.example"), display: "a***@fixture.example", created_by: uid },
    ]));
    expect(await syncClaimedHubSpot(admin, await claim())).toMatchObject({ company_count: 0, contact_count: 0, deal_count: 0, error_count: 0 });
    expect((await admin.from("hubspot_external_ids").select("space_id,entity_kind,local_id,external_id").eq("org_id", org).order("entity_kind")).data).toEqual(ids);
    const logs = (await client.from("hubspot_sync_logs").select("*").eq("space_id", A)).data;
    expect(logs!.some((log: { status: string }) => log.status === "success")).toBe(true);
    expect(JSON.stringify(logs)).not.toContain("alice@fixture.example");
    expect(JSON.stringify(logs)).not.toContain(`${tag} Company A`);
    await disconnectHubSpot(admin, org, A, uid, { fetcher: async () => { throw new Error("Mock disconnect must not call HubSpot"); } });
    await admin.from("hubspot_connections").update({ sync_enabled: false }).eq("space_id", B);
    const before = (await admin.from("hubspot_sync_logs").select("id").eq("space_id", A)).data!.length;
    expect((await runScheduledHubSpotSyncs(admin, { fetcher: async () => { throw new Error("Disconnected clients must not call HubSpot"); } })).synced).toBe(0);
    expect((await admin.from("hubspot_sync_logs").select("id").eq("space_id", A)).data).toHaveLength(before);
    expect((await client.from("hubspot_connections").select("status,sync_enabled").eq("space_id", A).single()).data).toMatchObject({ status: "disconnected", sync_enabled: false });
  }, 120_000);
});
