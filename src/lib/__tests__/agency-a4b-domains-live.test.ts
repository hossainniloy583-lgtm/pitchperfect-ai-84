import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { portalTxtName, portalTxtValue } from "../agency-domains";
import { brandingForHost, verifyAgencyDomain } from "../agency-domains.server";

const sessionPath = `${homedir()}/.cache/lovable-auth/session.json`;
const session = process.env["LOVABLE_BROWSER_SUPABASE_SESSION_JSON"] || (existsSync(sessionPath) ? JSON.stringify(JSON.parse(readFileSync(sessionPath, "utf8")).session) : undefined);
type Db = SupabaseClient<any>; // eslint-disable-line @typescript-eslint/no-explicit-any

describe.skipIf(!session)("agency A4b custom domains (fixtures only)", () => {
  const s = session ? JSON.parse(session) as { access_token: string; user: { id: string } } : null;
  const url = process.env["SUPABASE_URL"]!, key = process.env["SUPABASE_PUBLISHABLE_KEY"]!, adminKey = process.env["SUPABASE_SERVICE_ROLE_KEY"]!;
  const client = createClient(url, key, { auth: { persistSession: false }, global: { headers: { Authorization: `Bearer ${s?.access_token}` } } }) as Db;
  const admin = createClient(url, adminKey, { auth: { persistSession: false } }) as Db;
  const uid = s?.user.id ?? "", tag = `a4bdomainfixture${Date.now().toString(36)}`, A = crypto.randomUUID(), B = crypto.randomUUID();
  const domainA = `portal-a.${tag}.example.com`, domainB = `portal-b.${tag}.example.com`;
  let member = "", memberClient: Db;
  const ok = (r: { error: unknown }) => expect(r.error).toBeNull();
  beforeAll(async () => {
    if (!s) return;
    const email = `${tag}-member@example.invalid`, password = crypto.randomUUID();
    const made = await admin.auth.admin.createUser({ email, email_confirm: true, password });
    if (made.error || !made.data.user) throw new Error("fixture member"); member = made.data.user.id;
    memberClient = createClient(url, key, { auth: { persistSession: false } }) as Db;
    ok(await memberClient.auth.signInWithPassword({ email, password }));
    for (const [id, name] of [[A, "A"], [B, "B"]] as const) {
      ok(await admin.from("orgs").insert({ id, name: `${tag} ${name}`, created_by: uid }));
      ok(await admin.from("members").insert([{ org_id: id, user_id: uid, email: `${tag}-${name}-owner@example.invalid`, role: "owner" }, { org_id: id, user_id: member, email, role: "member" }]));
    }
    ok(await client.rpc("agency_domain_command", { _action: "save", _data: { orgId: A, domain: domainA, token: crypto.randomUUID().replaceAll("-", "") } }));
    ok(await client.rpc("agency_domain_command", { _action: "save", _data: { orgId: B, domain: domainB, token: crypto.randomUUID().replaceAll("-", "") } }));
  }, 120_000);
  afterAll(async () => {
    if (!s) return;
    const { cleanupWorkFixtureOrgs } = await import("./work-test-cleanup");
    await cleanupWorkFixtureOrgs(admin, [A, B]);
    if (member) await admin.auth.admin.deleteUser(member);
    expect((await admin.from("orgs").select("id").in("id", [A, B])).data).toEqual([]);
  }, 120_000);
  it("verifies TXT through mocked DoH and isolates host branding and edits", async () => {
    expect((await memberClient.rpc("agency_domain_command", { _action: "save", _data: { orgId: A, domain: "forbidden.example.com", token: crypto.randomUUID().replaceAll("-", "") } })).error?.message).toMatch(/Owner or admin/);
    const before = (await client.from("agency_portal_domains").select("*").eq("org_id", A).single()).data;
    let queried = "";
    const checked = await verifyAgencyDomain(admin, A, async host => { queried = host; return [`"rover-portal-" "verification=${before.verification_token}"`]; });
    expect(queried).toBe(portalTxtName(domainA));
    expect(checked.status).toBe("verified");
    expect((await brandingForHost(admin, domainA))?.orgId).toBe(A);
    expect(await brandingForHost(admin, domainA, B)).toBeNull();
    expect(await brandingForHost(admin, domainB)).toBeNull();
    expect(await brandingForHost(admin, `unknown.${tag}.example.com`)).toBeNull();
    const stillPending = await verifyAgencyDomain(admin, B, async () => []);
    expect(stillPending.status).toBe("pending");
    expect(stillPending.failure_reason).toBe("TXT record not found yet");
    expect(portalTxtValue(before.verification_token)).toContain(before.verification_token);
  }, 120_000);
});
