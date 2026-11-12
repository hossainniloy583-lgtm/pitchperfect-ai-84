import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { cleanupWorkFixtureOrgs } from "./work-test-cleanup";
import { hashOrgApiKey, newOrgApiKey } from "../org-api";
import { handleOrgApiRequest } from "../org-api.server";

const path = `${homedir()}/.cache/lovable-auth/session.json`;
const session = process.env["LOVABLE_BROWSER_SUPABASE_SESSION_JSON"] || (existsSync(path) ? JSON.stringify(JSON.parse(readFileSync(path, "utf8")).session) : undefined);
type Db = SupabaseClient<any>; // eslint-disable-line @typescript-eslint/no-explicit-any

describe.skipIf(!session)("A5b organization API keys (fixtures only)", () => {
  const s = session ? JSON.parse(session) as { user: { id: string } } : null;
  const admin = createClient(process.env["SUPABASE_URL"]!, process.env["SUPABASE_SERVICE_ROLE_KEY"]!, { auth: { persistSession: false } }) as Db;
  const uid = s?.user.id ?? "", tag = `a5bapifixture${Date.now().toString(36)}`;
  const org = crypto.randomUUID(), foreign = crypto.randomUUID(), space = crypto.randomUUID(), otherSpace = crypto.randomUUID(), foreignSpace = crypto.randomUUID();
  const key = newOrgApiKey(), keyId = crypto.randomUUID();
  const ok = (result: { error: unknown }) => expect(result.error).toBeNull();
  const call = (resource: string, secret = key) => handleOrgApiRequest(new Request(`http://localhost/api/v1/${resource}`, { headers: { Authorization: `Bearer ${secret}` } }), resource);
  beforeAll(async () => {
    if (!s) return;
    ok(await admin.from("orgs").insert([{ id: org, name: `${tag} agency`, created_by: uid }, { id: foreign, name: `${tag} foreign`, created_by: uid }]));
    ok(await admin.from("spaces").insert([{ id: space, org_id: org, name: `${tag} client A`, kind: "client" }, { id: otherSpace, org_id: org, name: `${tag} client B`, kind: "client" }, { id: foreignSpace, org_id: foreign, name: `${tag} foreign client`, kind: "client" }]));
    ok(await admin.from("prospects").insert([{ user_id: uid, org_id: org, space_id: space, business_name: `${tag} A`, industry: "Dental" }, { user_id: uid, org_id: org, space_id: otherSpace, business_name: `${tag} B`, industry: "Dental" }, { user_id: uid, org_id: foreign, space_id: foreignSpace, business_name: `${tag} foreign`, industry: "Dental" }]));
    ok(await admin.from("org_api_keys").insert({ id: keyId, org_id: org, space_id: space, name: `${tag} key`, key_hash: await hashOrgApiKey(key), scopes: ["clients", "prospects"], created_by: uid }));
  });
  afterAll(async () => { if (s) await cleanupWorkFixtureOrgs(admin, [org, foreign]); });

  it("hashes the secret, enforces scopes/client restrictions and never returns another org", async () => {
    const stored = await admin.from("org_api_keys").select("*").eq("id", keyId).single();
    expect(stored.data.key_hash).not.toBe(key);
    expect(Object.values(stored.data)).not.toContain(key);
    const clients = await call("clients"); expect(clients.status).toBe(200);
    const clientBody = await clients.json(); expect(clientBody.data.map((row: { id: string }) => row.id)).toEqual([space]);
    const prospects = await call("prospects"); expect(prospects.status).toBe(200);
    const prospectBody = await prospects.json(); expect(prospectBody.data).toHaveLength(1); expect(prospectBody.data[0].business_name).toBe(`${tag} A`);
    expect(JSON.stringify(prospectBody)).not.toContain("foreign");
    expect((await call("deals")).status).toBe(403);
    expect((await handleOrgApiRequest(new Request(`http://localhost/api/v1/prospects?space_id=${otherSpace}`, { headers: { Authorization: `Bearer ${key}` } }), "prospects")).status).toBe(403);
  });

  it("enforces the 60/minute counter, expiry and revocation", async () => {
    const window = await admin.rpc("org_api_key_authenticate", { _hash: await hashOrgApiKey(key) }); expect(window.data.error).toBeUndefined();
    ok(await admin.from("org_api_key_usage").update({ request_count: 59 }).eq("key_id", keyId));
    expect((await call("clients")).status).toBe(200);
    expect((await call("clients")).status).toBe(429);
    const expired = newOrgApiKey(); ok(await admin.from("org_api_keys").insert({ org_id: org, name: `${tag} expired`, key_hash: await hashOrgApiKey(expired), scopes: ["clients"], expires_at: new Date(0).toISOString(), created_by: uid }));
    expect((await call("clients", expired)).status).toBe(401);
    ok(await admin.from("org_api_keys").update({ revoked_at: new Date().toISOString() }).eq("id", keyId));
    expect((await call("clients")).status).toBe(401);
  });
});
