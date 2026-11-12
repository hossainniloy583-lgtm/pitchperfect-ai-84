import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { cleanupWorkFixtureOrgs } from "./work-test-cleanup";

const path = `${homedir()}/.cache/lovable-auth/session.json`;
const session = process.env["LOVABLE_BROWSER_SUPABASE_SESSION_JSON"] || (existsSync(path) ? JSON.stringify(JSON.parse(readFileSync(path, "utf8")).session) : undefined);
type Db = SupabaseClient<any>; // eslint-disable-line @typescript-eslint/no-explicit-any

describe.skipIf(!session)("A5b organization SSO (fixtures only)", () => {
  const s = session ? JSON.parse(session) as { user: { id: string } } : null;
  const url = process.env["SUPABASE_URL"]!, key = process.env["SUPABASE_PUBLISHABLE_KEY"]!, service = process.env["SUPABASE_SERVICE_ROLE_KEY"]!;
  const admin = createClient(url, service, { auth: { persistSession: false } }) as Db;
  const uid = s?.user.id ?? "", tag = `a5bssofixture${Date.now().toString(36)}`, org = crypto.randomUUID(), space = crypto.randomUUID();
  let staff = "", joiner = "", staffClient: Db;
  const staffEmail = `${tag}-staff@example.invalid`, joinerEmail = `${tag}-joiner@example.invalid`;
  const ok = (result: { error: unknown }) => expect(result.error).toBeNull();
  beforeAll(async () => {
    if (!s) return;
    const password = crypto.randomUUID();
    const madeStaff = await admin.auth.admin.createUser({ email: staffEmail, password, email_confirm: true });
    const madeJoiner = await admin.auth.admin.createUser({ email: joinerEmail, password: crypto.randomUUID(), email_confirm: true });
    if (madeStaff.error || !madeStaff.data.user || madeJoiner.error || !madeJoiner.data.user) throw new Error("fixture users");
    staff = madeStaff.data.user.id; joiner = madeJoiner.data.user.id;
    staffClient = createClient(url, key, { auth: { persistSession: false } }) as Db;
    ok(await staffClient.auth.signInWithPassword({ email: staffEmail, password }));
    ok(await admin.from("orgs").insert({ id: org, name: `${tag} agency`, created_by: uid }));
    ok(await admin.from("members").insert([{ org_id: org, user_id: uid, email: `${tag}-owner@example.invalid`, role: "owner" }, { org_id: org, user_id: staff, email: staffEmail, role: "member" }]));
    ok(await admin.from("spaces").insert({ id: space, org_id: org, name: `${tag} client`, kind: "client" }));
    ok(await admin.from("space_members").insert({ org_id: org, space_id: space, user_id: staff }));
    ok(await admin.from("prospects").insert({ user_id: staff, business_name: `${tag} personal`, industry: "Test" }));
    ok(await admin.from("org_settings").upsert({ org_id: org, allowed_email_domains: ["example.invalid"], sso_auto_join: true, sso_only_staff: true, updated_by: uid }));
  });
  afterAll(async () => {
    if (!s) return;
    await admin.from("prospects").delete().eq("user_id", staff).like("business_name", `${tag}%`);
    await cleanupWorkFixtureOrgs(admin, [org]);
    if (staff) await admin.auth.admin.deleteUser(staff);
    if (joiner) await admin.auth.admin.deleteUser(joiner);
  });

  it("blocks password staff at direct org RPCs while leaving personal data readable", async () => {
    const status = await staffClient.rpc("org_sso_command", { _action: "status", _data: { orgId: org } });
    ok(status); expect(status.data).toMatchObject({ required: true, satisfied: false });
    expect((await staffClient.rpc("rover_scope_role", { _org: org, _space: space })).data).toBeNull();
    expect((await staffClient.from("spaces").select("id").eq("id", space)).data).toEqual([]);
    const personal = await staffClient.from("prospects").select("id").like("business_name", `${tag}%`);
    ok(personal); expect(personal.data).toHaveLength(1);
    expect((await staffClient.rpc("join_org_by_email_domain")).data).toMatchObject({ joined: false, reason: "sso_required" });
  });

  it("OAuth domain auto-join creates only a member and assigns no client space", async () => {
    const result = await admin.rpc("org_domain_join", { _user: joiner, _email: joinerEmail, _methods: ["oauth"] });
    ok(result); expect(result.data).toMatchObject({ joined: true, orgId: org, clientAccess: 0 });
    const membership = await admin.from("members").select("role").eq("org_id", org).eq("user_id", joiner).single();
    expect(membership.data?.role).toBe("member");
    expect((await admin.from("space_members").select("space_id").eq("org_id", org).eq("user_id", joiner)).data).toEqual([]);
    expect((await admin.from("org_audit_events").select("action").eq("org_id", org).eq("action", "member.sso_auto_joined")).data).toHaveLength(1);
  });

  it("only owner/admin can change SSO policy and auto-join requires a domain", async () => {
    expect((await staffClient.rpc("org_sso_command", { _action: "save", _data: { orgId: org, allowedDomains: [], autoJoin: false, ssoOnlyStaff: false } })).error?.message).toMatch(/Owner or admin/);
    const owner = createClient(url, key, { auth: { persistSession: false }, global: { headers: { Authorization: `Bearer ${JSON.parse(session!).access_token}` } } }) as Db;
    expect((await owner.rpc("org_sso_command", { _action: "save", _data: { orgId: org, allowedDomains: [], autoJoin: true, ssoOnlyStaff: false } })).error?.message).toMatch(/Add an allowed email domain/);
  });
});
