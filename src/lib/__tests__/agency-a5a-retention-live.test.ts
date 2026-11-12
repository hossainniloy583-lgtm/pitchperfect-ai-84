import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { cleanupWorkFixtureOrgs } from "./work-test-cleanup";

const path = `${homedir()}/.cache/lovable-auth/session.json`;
const session = process.env["LOVABLE_BROWSER_SUPABASE_SESSION_JSON"] || (existsSync(path) ? JSON.stringify(JSON.parse(readFileSync(path, "utf8")).session) : undefined);
type Db = SupabaseClient<any>; // eslint-disable-line @typescript-eslint/no-explicit-any
const old = (days: number) => new Date(Date.now() - days * 86_400_000).toISOString();

describe.skipIf(!session)("A5a bounded retention (one fixture org only)", () => {
  const s = session ? JSON.parse(session) as { access_token: string; user: { id: string } } : null;
  const url = process.env["SUPABASE_URL"]!, key = process.env["SUPABASE_PUBLISHABLE_KEY"]!, service = process.env["SUPABASE_SERVICE_ROLE_KEY"]!;
  const admin = createClient(url, service, { auth: { persistSession: false } }) as Db;
  const client = createClient(url, key, { auth: { persistSession: false }, global: { headers: { Authorization: `Bearer ${s?.access_token}` } } }) as Db;
  const uid = s?.user.id ?? "", tag = `a5aretentionfixture${Date.now().toString(36)}`, org = crypto.randomUUID(), space = crypto.randomUUID();
  const audits = [crypto.randomUUID(), crypto.randomUUID(), crypto.randomUUID()], recentAudit = crypto.randomUUID();
  const syncs = [crypto.randomUUID(), crypto.randomUUID()], recentSync = crypto.randomUUID(), notices = [crypto.randomUUID(), crypto.randomUUID()], recentNotice = crypto.randomUUID();
  const report = crypto.randomUUID(), links = [crypto.randomUUID(), crypto.randomUUID()], recentLink = crypto.randomUUID(), prospect = crypto.randomUUID();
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
    ok(await admin.from("space_members").insert({ org_id: org, space_id: space, user_id: uid }));
    ok(await admin.from("prospects").insert({ id: prospect, user_id: uid, org_id: org, space_id: space, business_name: `${tag} core`, industry: "Fixture", created_at: old(4000) }));
    ok(await admin.from("org_audit_events").insert([
      ...audits.map(id => ({ id, org_id: org, action: "fixture.expired", target_type: "fixture", created_at: old(400) })),
      { id: recentAudit, org_id: org, action: "fixture.recent", target_type: "fixture", created_at: old(10) },
    ]));
    ok(await admin.from("hubspot_sync_logs").insert([...syncs.map(id => ({ id, org_id: org, space_id: space, trigger_kind: "manual", status: "success", created_at: old(100) })), { id: recentSync, org_id: org, space_id: space, trigger_kind: "manual", status: "success", created_at: old(1) }]));
    ok(await admin.from("notifications").insert([...notices.map(id => ({ id, org_id: org, user_id: uid, kind: "mention", subject_type: "message", subject_id: crypto.randomUUID(), dedupe_key: `${tag}-${id}`, created_at: old(100) })), { id: recentNotice, org_id: org, user_id: uid, kind: "mention", subject_type: "message", subject_id: crypto.randomUUID(), dedupe_key: `${tag}-recent`, created_at: old(1) }]));
    ok(await admin.from("client_reports").insert({ id: report, org_id: org, space_id: space, created_by: uid, period_kind: "week", period_start: "2026-01-01", period_end: "2026-01-08", snapshot: {} }));
    ok(await admin.from("report_links").insert([...links.map((id, index) => ({ id, report_id: report, org_id: org, space_id: space, token_hash: `${index}${"a".repeat(63)}`, expires_at: old(40) })), { id: recentLink, report_id: report, org_id: org, space_id: space, token_hash: "b".repeat(64), expires_at: old(-10) }]));
  }, 120_000);
  afterAll(async () => { if (!s) return; await cleanupWorkFixtureOrgs(admin, [org]); if (member) await admin.auth.admin.deleteUser(member); }, 120_000);

  it("enforces roles and 90-day minimum, deletes only expired allowlisted rows in batches, and audits counts", async () => {
    expect((await memberClient.rpc("org_retention_command", { _action: "save", _data: { orgId: org, auditDays: 90, syncLogDays: 7, notificationDays: 7, reportLinkDays: 1 } })).error?.message).toMatch(/Owner or admin/);
    expect((await client.rpc("org_retention_command", { _action: "save", _data: { orgId: org, auditDays: 89, syncLogDays: 7, notificationDays: 7, reportLinkDays: 1 } })).error?.message).toMatch(/Invalid retention/);
    ok(await client.rpc("org_retention_command", { _action: "save", _data: { orgId: org, auditDays: 90, syncLogDays: 7, notificationDays: 7, reportLinkDays: 1 } }));
    expect((await client.rpc("run_org_retention_scoped", { _batch: 1, _only_org: org })).error?.code).toBe("42501");
    expect((await admin.from("org_audit_events").delete().eq("id", audits[0])).error?.message).toMatch(/append-only/);

    const first = await admin.rpc("run_org_retention_scoped", { _batch: 1, _only_org: org });
    ok(first); expect(first.data).toMatchObject({ audit: 1, syncLogs: 1, notifications: 1, reportLinks: 1 });
    expect((await admin.from("org_audit_events").select("id").in("id", audits)).data).toHaveLength(2);
    expect((await admin.from("hubspot_sync_logs").select("id").in("id", syncs)).data).toHaveLength(1);
    expect((await admin.from("notifications").select("id").in("id", notices)).data).toHaveLength(1);
    expect((await admin.from("report_links").select("id").in("id", links)).data).toHaveLength(1);
    ok(await admin.rpc("run_org_retention_scoped", { _batch: 500, _only_org: org }));
    for (const [table, ids] of [["org_audit_events", audits], ["hubspot_sync_logs", syncs], ["notifications", notices], ["report_links", links]] as const) expect((await admin.from(table).select("id").in("id", ids)).data).toEqual([]);
    for (const [table, id] of [["org_audit_events", recentAudit], ["hubspot_sync_logs", recentSync], ["notifications", recentNotice], ["report_links", recentLink], ["prospects", prospect], ["client_reports", report]] as const) expect((await admin.from(table).select("id").eq("id", id)).data).toHaveLength(1);
    const ran = await client.from("org_audit_events").select("action,metadata").eq("org_id", org).eq("action", "retention.ran").order("created_at", { ascending: false }).limit(1).single();
    ok(ran); if (!ran.data) throw new Error("retention audit missing");
    expect(ran.data.metadata).toMatchObject({ audit: 2, syncLogs: 1, notifications: 1, reportLinks: 1, batch: 500 });
    expect(JSON.stringify(ran.data)).not.toContain(`${tag} core`);
  }, 120_000);
});
