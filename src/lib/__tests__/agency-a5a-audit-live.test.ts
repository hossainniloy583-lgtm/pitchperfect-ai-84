import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { cleanupWorkFixtureOrgs } from "./work-test-cleanup";

const path = `${homedir()}/.cache/lovable-auth/session.json`;
const session = process.env["LOVABLE_BROWSER_SUPABASE_SESSION_JSON"] || (existsSync(path) ? JSON.stringify(JSON.parse(readFileSync(path, "utf8")).session) : undefined);
type Db = SupabaseClient<any>; // eslint-disable-line @typescript-eslint/no-explicit-any

describe.skipIf(!session)("A5a append-only org audit (fixtures only)", () => {
  const s = session ? JSON.parse(session) as { access_token: string; user: { id: string } } : null;
  const url = process.env["SUPABASE_URL"]!, key = process.env["SUPABASE_PUBLISHABLE_KEY"]!, service = process.env["SUPABASE_SERVICE_ROLE_KEY"]!;
  const admin = createClient(url, service, { auth: { persistSession: false } }) as Db;
  const client = createClient(url, key, { auth: { persistSession: false }, global: { headers: { Authorization: `Bearer ${s?.access_token}` } } }) as Db;
  const uid = s?.user.id ?? "", tag = `a5aauditfixture${Date.now().toString(36)}`, org = crypto.randomUUID(), space = crypto.randomUUID();
  let member = "", memberClient: Db;
  const ok = (result: { error: unknown }) => expect(result.error).toBeNull();
  beforeAll(async () => {
    if (!s) return;
    const email = `${tag}-member@example.invalid`, password = crypto.randomUUID();
    const made = await admin.auth.admin.createUser({ email, password, email_confirm: true });
    if (made.error || !made.data.user) throw new Error("fixture member"); member = made.data.user.id;
    memberClient = createClient(url, key, { auth: { persistSession: false } }) as Db;
    ok(await memberClient.auth.signInWithPassword({ email, password }));
    ok(await admin.from("orgs").insert({ id: org, name: `${tag} agency`, created_by: uid }));
    ok(await admin.from("members").insert([{ org_id: org, user_id: uid, email: `${tag}-owner@example.invalid`, role: "owner" }, { org_id: org, user_id: member, email, role: "member" }]));
    ok(await admin.from("spaces").insert({ id: space, org_id: org, name: `${tag} client`, kind: "client" }));
    ok(await admin.from("space_members").insert({ org_id: org, space_id: space, user_id: member }));
    ok(await admin.from("sender_identities").insert({ user_id: uid, org_id: org, space_id: space, from_name: "Fixture sender", from_email: `${tag}@example.invalid` }));
  });
  afterAll(async () => { if (!s) return; await cleanupWorkFixtureOrgs(admin, [org]); if (member) await admin.auth.admin.deleteUser(member); });
  it("records body-free actions, restricts reads, audits export and refuses client mutation", async () => {
    const before = await client.from("org_audit_events").select("action,metadata").eq("org_id", org);
    ok(before);
    for (const action of ["members.insert", "spaces.insert", "space_members.insert", "sender_identities.insert"]) expect(before.data?.map(row => row.action)).toContain(action);
    expect(JSON.stringify(before.data)).not.toContain("Fixture sender");
    expect(JSON.stringify(before.data)).not.toContain(`${tag}@example.invalid`);
    expect((await memberClient.from("org_audit_events").select("id").eq("org_id", org)).data).toEqual([]);
    ok(await client.rpc("audit_org_export", { _org: org, _count: before.data?.length ?? 0 }));
    expect((await client.from("org_audit_events").select("id").eq("org_id", org).eq("action", "audit.exported")).data).toHaveLength(1);
    expect((await client.from("org_audit_events").update({ action: "forged" }).eq("org_id", org)).error?.code).toBe("42501");
    expect((await client.from("org_audit_events").delete().eq("org_id", org)).error?.code).toBe("42501");
  });
});
