import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";

const sessionPath = `${homedir()}/.cache/lovable-auth/session.json`;
const session = process.env["LOVABLE_BROWSER_SUPABASE_SESSION_JSON"] || (existsSync(sessionPath) ? JSON.stringify(JSON.parse(readFileSync(sessionPath, "utf8")).session) : undefined);
type Db = SupabaseClient<any>; // eslint-disable-line @typescript-eslint/no-explicit-any

describe.skipIf(!session)("agency A4b sender identities (fixtures only)", () => {
  const s = session ? JSON.parse(session) as { access_token: string; user: { id: string } } : null;
  const url = process.env["SUPABASE_URL"]!, key = process.env["SUPABASE_PUBLISHABLE_KEY"]!, adminKey = process.env["SUPABASE_SERVICE_ROLE_KEY"]!;
  const client = createClient(url, key, { auth: { persistSession: false }, global: { headers: { Authorization: `Bearer ${s?.access_token}` } } }) as Db;
  const admin = createClient(url, adminKey, { auth: { persistSession: false } }) as Db;
  const uid = s?.user.id ?? "", tag = `a4bidentityfixture${Date.now().toString(36)}`, org = crypto.randomUUID(), A = crypto.randomUUID(), B = crypto.randomUUID();
  const prospect = crypto.randomUUID(), draft = crypto.randomUUID(), personalDraft = crypto.randomUUID();
  let member = "", memberClient: Db, a1 = "", a2 = "", b1 = "", personal = "";
  const ok = (r: { error: unknown }) => expect(r.error).toBeNull();
  const input = (name: string, email: string) => ({ fromName: name, fromEmail: email, replyTo: null, signature: "Fixture signature", physicalAddress: null, dailySendCap: 50 });

  beforeAll(async () => {
    if (!s) return;
    const password = crypto.randomUUID(), email = `${tag}-member@example.invalid`;
    const made = await admin.auth.admin.createUser({ email, email_confirm: true, password });
    if (made.error || !made.data.user) throw new Error("fixture member");
    member = made.data.user.id;
    memberClient = createClient(url, key, { auth: { persistSession: false } }) as Db;
    ok(await memberClient.auth.signInWithPassword({ email, password }));
    ok(await admin.from("orgs").insert({ id: org, name: `${tag} agency`, created_by: uid }));
    ok(await admin.from("members").insert([{ org_id: org, user_id: uid, email: `${tag}-owner@example.invalid`, role: "owner" }, { org_id: org, user_id: member, email, role: "member" }]));
    ok(await admin.from("spaces").insert([{ id: A, org_id: org, name: `${tag} A`, kind: "client" }, { id: B, org_id: org, name: `${tag} B`, kind: "client" }]));
    ok(await admin.from("space_members").insert([{ org_id: org, space_id: A, user_id: uid }, { org_id: org, space_id: B, user_id: uid }, { org_id: org, space_id: A, user_id: member }]));
    await Promise.all([A, B].map(async space => ok(await admin.rpc("work_init_space", { _space: space }))));
    ok(await admin.from("prospects").insert({ id: prospect, user_id: member, org_id: org, space_id: A, business_name: `${tag} Prospect`, industry: "Dental" }));
    const content = "Subject: Fixture\nA factual invitation";
    const personalProspect = crypto.randomUUID();
    ok(await admin.from("prospects").insert({ id: personalProspect, user_id: uid, business_name: `${tag} Personal`, industry: "Dental" }));
    ok(await admin.from("outreach_messages").insert([{ id: draft, user_id: member, org_id: org, space_id: A, prospect_id: prospect, channel: "email", content }, { id: personalDraft, user_id: uid, prospect_id: personalProspect, channel: "email", content }]));
    const save = async (spaceId: string | undefined, name: string, email: string) => {
      const result = await client.rpc("client_sender_identity_command", { _action: "save", _data: { ...input(name, email), ...(spaceId ? { orgId: org, spaceId } : {}) } });
      ok(result); return result.data.id as string;
    };
    a1 = await save(A, `${tag} A1`, `${tag}-a1@example.invalid`);
    a2 = await save(A, `${tag} A2`, `${tag}-a2@example.invalid`);
    b1 = await save(B, `${tag} B1`, `${tag}-b1@example.invalid`);
    personal = await save(undefined, `${tag} Personal`, `${tag}-personal@example.invalid`);
  }, 120_000);

  afterAll(async () => {
    if (!s) return;
    await admin.from("verifications").delete().eq("org_id", org);
    await admin.from("prospects").delete().eq("org_id", org);
    await admin.from("outreach_messages").delete().eq("id", personalDraft);
    await admin.from("prospects").delete().eq("user_id", uid).like("business_name", `${tag}%`);
    await admin.from("sender_identities").delete().eq("user_id", uid).is("org_id", null).like("from_email", `${tag}%`);
    await admin.from("rate_limits").delete().eq("subject", uid);
    await admin.from("orgs").delete().eq("id", org);
    if (member) await admin.auth.admin.deleteUser(member);
    expect((await admin.from("orgs").select("id").eq("id", org)).data).toEqual([]);
  }, 120_000);

  it("isolates Personal and client identities, blocks unverified sending and resets approvals on identity edits", async () => {
    expect((await memberClient.rpc("client_sender_identity_command", { _action: "save", _data: { ...input("Forbidden", "forbidden@example.invalid"), orgId: org, spaceId: A } })).error?.message).toMatch(/Manager or admin/);
    const readable = await memberClient.from("sender_identities").select("id").eq("org_id", org);
    ok(readable); expect(new Set(readable.data?.map((row: { id: string }) => row.id))).toEqual(new Set([a1, a2]));
    expect((await memberClient.rpc("client_sender_identity_command", { _action: "assign", _data: { orgId: org, spaceId: A, draftId: draft, identityId: b1 } })).error?.message).toMatch(/not in this scope/);
    expect((await client.rpc("client_sender_identity_command", { _action: "assign", _data: { orgId: org, spaceId: A, draftId: draft, identityId: personal } })).error?.message).toMatch(/not in this scope/);
    expect((await client.rpc("client_sender_identity_command", { _action: "assign", _data: { draftId: personalDraft, identityId: a1 } })).error?.message).toMatch(/not in this scope/);
    ok(await memberClient.rpc("client_sender_identity_command", { _action: "assign", _data: { orgId: org, spaceId: A, draftId: draft, identityId: a1 } }));
    const { assertDraftSendIdentity } = await import("../sender-identities.server");
    const scope = { kind: "client" as const, orgId: org, spaceId: A };
    await expect(assertDraftSendIdentity(memberClient, member, scope, draft)).rejects.toThrow(/not verified/);
    ok(await admin.from("sender_identities").update({ domain_verified: true, verified_at: new Date().toISOString() }).in("id", [a1, a2]));
    expect((await assertDraftSendIdentity(memberClient, member, scope, draft))?.id).toBe(a1);

    ok(await client.rpc("client_approval_command", { _action: "settings", _data: { orgId: org, spaceId: A, managerReviewFor: ["outreach"] } }));
    const content = "Subject: Fixture\nA factual invitation";
    const { bodyHash } = await import("../verify/verify");
    ok(await admin.from("verifications").insert({ user_id: member, org_id: org, space_id: A, source_kind: "outreach_message", source_id: draft, prospect_id: prospect, kind: "email", title: "Fixture", body_hash: await bodyHash(content), verdict: "pass", version: 1 }));
    const shared = await memberClient.rpc("client_portal_command", { _action: "share", _data: { orgId: org, spaceId: A, kind: "drafts", ids: [draft], includeContacts: false } });
    ok(shared); expect(shared.data.state).toBe("pending_manager");
    const item = await admin.from("client_share_items").select("sender_identity_id,snapshot").eq("request_id", shared.data.id).single();
    expect(item.data?.sender_identity_id).toBe(a1); expect((item.data?.snapshot as any).sender.fromEmail).toBe(`${tag}-a1@example.invalid`); // eslint-disable-line @typescript-eslint/no-explicit-any
    ok(await client.rpc("client_sender_identity_command", { _action: "assign", _data: { orgId: org, spaceId: A, draftId: draft, identityId: a2 } }));
    expect((await admin.from("client_share_requests").select("status").eq("id", shared.data.id).single()).data?.status).toBe("invalidated");

    ok(await admin.from("sender_identities").update({ daily_send_cap: 1 }).eq("id", a2));
    ok(await admin.from("prospect_activities").insert({ user_id: member, org_id: org, space_id: A, prospect_id: prospect, kind: "sent", channel: "email", sender_identity_id: a2 }));
    await expect(assertDraftSendIdentity(memberClient, member, scope, draft)).rejects.toThrow(/daily cap of 1/);
  }, 180_000);
});
