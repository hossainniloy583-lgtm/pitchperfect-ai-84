import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { cleanupWorkFixtureOrgs } from "./work-test-cleanup";

const path = `${homedir()}/.cache/lovable-auth/session.json`;
const session = process.env["LOVABLE_BROWSER_SUPABASE_SESSION_JSON"] || (existsSync(path) ? JSON.stringify(JSON.parse(readFileSync(path, "utf8")).session) : undefined);
type Db = SupabaseClient<any>; // eslint-disable-line @typescript-eslint/no-explicit-any

describe.skipIf(!session)("A5a org MFA server enforcement (fixtures only)", () => {
  const s = session ? JSON.parse(session) as { user: { id: string } } : null;
  const url = process.env["SUPABASE_URL"]!, key = process.env["SUPABASE_PUBLISHABLE_KEY"]!, service = process.env["SUPABASE_SERVICE_ROLE_KEY"]!;
  const admin = createClient(url, service, { auth: { persistSession: false } }) as Db;
  const uid = s?.user.id ?? "", tag = `a5amfafixture${Date.now().toString(36)}`, org = crypto.randomUUID(), space = crypto.randomUUID();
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
    ok(await admin.from("space_members").insert([{ org_id: org, space_id: space, user_id: uid }, { org_id: org, space_id: space, user_id: member }]));
    ok(await admin.from("prospects").insert({ user_id: member, business_name: `${tag} personal`, industry: "Test" }));
  });
  afterAll(async () => {
    if (!s) return;
    await admin.from("prospects").delete().eq("user_id", member).like("business_name", `${tag}%`);
    await cleanupWorkFixtureOrgs(admin, [org]);
    if (member) await admin.auth.admin.deleteUser(member);
  });
  it("refuses owner self-lockout, blocks direct org RPCs at AAL1 and leaves personal reads unaffected", async () => {
    const ownerClient = createClient(url, key, { auth: { persistSession: false }, global: { headers: { Authorization: `Bearer ${JSON.parse(session!).access_token}` } } }) as Db;
    const locked = await ownerClient.rpc("org_security_command", { _action: "mfa", _data: { orgId: org, requireStaff2fa: true, requireGuest2fa: false } });
    expect(locked.error?.message).toMatch(/Enable and verify two-factor/);
    ok(await admin.from("org_settings").upsert({ org_id: org, require_staff_2fa: true, updated_by: uid }));
    const status = await memberClient.rpc("org_security_command", { _action: "status", _data: { orgId: org } });
    ok(status); expect(status.data).toMatchObject({ required: true, aal2: false });
    expect((await memberClient.rpc("rover_scope_role", { _org: org, _space: space })).data).toBeNull();
    expect((await memberClient.from("spaces").select("id").eq("id", space)).data).toEqual([]);
    const personal = await memberClient.from("prospects").select("id").like("business_name", `${tag}%`);
    ok(personal); expect(personal.data).toHaveLength(1);
  });
});
