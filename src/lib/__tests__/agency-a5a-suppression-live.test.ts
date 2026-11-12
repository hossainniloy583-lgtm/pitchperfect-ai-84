import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { cleanupWorkFixtureOrgs } from "./work-test-cleanup";

const path = `${homedir()}/.cache/lovable-auth/session.json`;
const session = process.env["LOVABLE_BROWSER_SUPABASE_SESSION_JSON"] || (existsSync(path) ? JSON.stringify(JSON.parse(readFileSync(path, "utf8")).session) : undefined);
type Db = SupabaseClient<any>; // eslint-disable-line @typescript-eslint/no-explicit-any

describe.skipIf(!session)("A5a suppression isolation and enforcement (fixtures only)", () => {
  const s = session ? JSON.parse(session) as { access_token: string; user: { id: string } } : null;
  const url = process.env["SUPABASE_URL"]!, key = process.env["SUPABASE_PUBLISHABLE_KEY"]!, service = process.env["SUPABASE_SERVICE_ROLE_KEY"]!;
  const admin = createClient(url, service, { auth: { persistSession: false } }) as Db;
  const client = createClient(url, key, { auth: { persistSession: false }, global: { headers: { Authorization: `Bearer ${s?.access_token}` } } }) as Db;
  const uid = s?.user.id ?? "", tag = `a5asuppressionfixture${Date.now().toString(36)}`, org = crypto.randomUUID(), A = crypto.randomUUID(), B = crypto.randomUUID();
  const prospect = crypto.randomUUID(), draft = crypto.randomUUID(), request = crypto.randomUUID(), mission = crypto.randomUUID();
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
    ok(await admin.from("spaces").insert([{ id: A, org_id: org, name: `${tag} A`, kind: "client" }, { id: B, org_id: org, name: `${tag} B`, kind: "client" }]));
    ok(await admin.from("space_members").insert([{ org_id: org, space_id: A, user_id: uid }, { org_id: org, space_id: A, user_id: member }, { org_id: org, space_id: B, user_id: uid }]));
    ok(await admin.from("prospects").insert({ id: prospect, user_id: member, org_id: org, space_id: A, business_name: `${tag} blocked`, industry: "Fixture", website: "https://blocked.example" }));
    ok(await admin.from("outreach_messages").insert({ id: draft, user_id: member, org_id: org, space_id: A, prospect_id: prospect, channel: "email", content: "Fixture draft" }));
    ok(await admin.from("agent_missions").insert({ id: mission, user_id: uid, org_id: org, space_id: A, prospect_id: prospect, kind: "mission", goal: "Fixture send", title: "Fixture send", status: "running" }));
  }, 120_000);
  afterAll(async () => { if (!s) return; await cleanupWorkFixtureOrgs(admin, [org]); if (member) await admin.auth.admin.deleteUser(member); }, 120_000);

  it("hashes/masks entries, isolates scopes, blocks member removal, approval submission and Team sends", async () => {
    ok(await client.rpc("suppression_command", { _action: "add", _data: { orgId: org, spaceId: null, entry: { kind: "domain", value: "Blocked.Example" } } }));
    ok(await memberClient.rpc("suppression_command", { _action: "add", _data: { orgId: org, spaceId: A, entry: { kind: "email", value: "Person@Client.example" } } }));
    const entries = (await memberClient.from("suppression_entries").select("id,kind,value_hash,display,org_id,space_id").eq("org_id", org)).data ?? [];
    expect(entries).toHaveLength(2);
    const emailEntry = entries.find((row: { kind: string }) => row.kind === "email");
    if (!emailEntry) throw new Error("email suppression fixture missing");
    expect(emailEntry.display).toBe("p***@client.example");
    expect(emailEntry.value_hash).toMatch(/^[0-9a-f]{64}$/);
    expect(JSON.stringify(entries)).not.toContain("Person@Client.example");
    expect((await memberClient.rpc("suppression_command", { _action: "remove", _data: { orgId: org, spaceId: A, id: emailEntry.id } })).error?.message).toMatch(/cannot remove/);

    const match = async (space: string | null, email: string | null, domain: string | null, user = uid) => (await admin.rpc("suppression_match", { _user: user, _org: org, _space: space, _email: email, _domain: domain })).data;
    expect(await match(A, null, "sub.blocked.example")).toBe("org list");
    expect(await match(B, null, "blocked.example")).toBe("org list");
    expect(await match(A, "person@client.example", null)).toBe("client list");
    expect(await match(B, "person@client.example", null)).toBeNull();
    expect((await admin.rpc("suppression_match", { _user: uid, _org: null, _space: null, _email: "person@client.example", _domain: "blocked.example" })).data).toBeNull();

    expect((await admin.rpc("suppression_assert_prospect", { _user: member, _org: org, _space: A, _prospect: prospect })).error?.message).toMatch(/Suppressed: prospect is on the org list/);
    ok(await admin.from("client_share_requests").insert({ id: request, org_id: org, space_id: A, created_by: member, kind: "drafts", title: "Fixture approval" }));
    expect((await admin.from("client_share_items").insert({ request_id: request, org_id: org, space_id: A, source_id: draft, snapshot: {}, body_hash: null })).error?.message).toMatch(/Suppressed:/);

    const { enforceAction } = await import("../agents/guardrails.server");
    await expect(enforceAction(uid, mission, "writer", "send_message", { body: "Fixture" })).rejects.toMatchObject({ rule: "suppressed" });
    expect((await client.from("org_audit_events").select("action,metadata").eq("org_id", org).eq("target_type", "suppression_entries")).data).toHaveLength(2);
  }, 120_000);
});
