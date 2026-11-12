import { expect, it } from "vitest";
import { createClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import { hashReportToken, newReportToken } from "../client-reports";
import { cleanupWorkFixtureOrgs } from "./work-test-cleanup";
const configured = Boolean(process.env["SUPABASE_URL"] && process.env["SUPABASE_SERVICE_ROLE_KEY"]);
it.skipIf(!configured)("A3 reports: frozen snapshots, draft-only scheduler, guest isolation and hash-only expiring revocable rate-limited links", async () => {
  const url = process.env["SUPABASE_URL"], service = process.env["SUPABASE_SERVICE_ROLE_KEY"], key = process.env["SUPABASE_PUBLISHABLE_KEY"];
  if (!url || !service || !key) throw new Error("Fixture configuration missing");
  const admin = createClient<Database>(url, service, { auth: { persistSession: false } }); const users: string[] = []; const callers: ReturnType<typeof createClient<Database>>[] = [];
  const org = crypto.randomUUID(), A = crypto.randomUUID(), B = crypto.randomUUID(), p = crypto.randomUUID(), tag = `reports-${crypto.randomUUID()}-fixture`;
  const linkId = crypto.randomUUID();
  const ok = (r: { error: unknown }) => expect(r.error).toBeNull();
  try {
    for (const role of ["owner", "guest"] as const) {
      const email = `${tag}-${role}@example.invalid`, password = crypto.randomUUID(); const u = await admin.auth.admin.createUser({ email, password, email_confirm: true });
      if (!u.data.user) throw new Error("Fixture user missing"); users.push(u.data.user.id);
      const caller = createClient<Database>(url, key, { auth: { persistSession: false } }); ok(await caller.auth.signInWithPassword({ email, password })); callers.push(caller);
    }
    const [owner, guest] = users, [staff, client] = callers; if (!owner || !guest || !staff || !client) throw new Error("Fixture callers missing");
    ok(await admin.from("orgs").insert({ id: org, name: tag, created_by: owner }));
    ok(await admin.from("members").insert([{ org_id: org, user_id: owner, role: "owner", email: "owner@example.invalid" }, { org_id: org, user_id: guest, role: "guest", email: "guest@example.invalid" }]));
    ok(await admin.from("spaces").insert([{ id: A, org_id: org, kind: "client", name: "Client A", target_meetings_per_month: 2 }, { id: B, org_id: org, kind: "client", name: "Client B" }]));
    ok(await admin.from("space_members").insert([{ org_id: org, space_id: A, user_id: owner }, { org_id: org, space_id: A, user_id: guest }]));
    ok(await admin.rpc("work_init_space", { _space: A }));
    ok(await admin.from("prospects").insert({ id: p, user_id: owner, org_id: org, space_id: A, business_name: "Meeting Company", industry: "Dental", notes: "SECRET BODY private@example.invalid" }));
    ok(await admin.from("analyses").insert({ user_id: owner, org_id: org, space_id: A, prospect_id: p, analysis_json: {}, created_at: "2026-10-12T12:00:00Z" }));
    ok(await admin.from("prospect_activities").insert({ user_id: owner, org_id: org, space_id: A, prospect_id: p, kind: "meeting", detail: "SECRET CONTACT private@example.invalid", created_at: "2026-10-12T12:00:00Z" }));
    const create = (spaceId: string) => staff.rpc("client_report_command", { _action: "create", _data: { orgId: org, spaceId, periodKind: "month", start: "2026-10-01", end: "2026-11-01", highlights: "private@example.invalid staff text", includeMeetings: true } });
    const made = await create(A); ok(made); const id = (made.data as { id: string }).id;
    const foreign = await create(B); ok(foreign);
    ok(await staff.rpc("client_report_command", { _action: "share", _data: { reportId: (foreign.data as { id: string }).id } }));
    expect((await client.from("client_reports").select("*").eq("org_id", org)).data).toEqual([]);
    const before = await admin.from("client_reports").select("snapshot").eq("id", id).single(); ok(before);
    expect((before.data?.snapshot as { researched: number; meetings: number })).toMatchObject({ researched: 1, meetings: 1 });
    ok(await admin.from("prospect_activities").insert({ user_id: owner, org_id: org, space_id: A, prospect_id: p, kind: "meeting", created_at: "2026-10-13T12:00:00Z" }));
    expect((await admin.from("client_reports").select("snapshot").eq("id", id).single()).data?.snapshot).toEqual(before.data?.snapshot);
    ok(await staff.rpc("client_report_command", { _action: "share", _data: { reportId: id } }));
    expect((await client.from("client_reports").select("id").eq("org_id", org)).data).toEqual([{ id }]);
    expect((await client.from("notifications").select("subject_type").eq("org_id", org)).data).toEqual([{ subject_type: "task" }]);
    expect((await client.from("client_reports").update({ shared_at: null }).eq("id", id)).error).toBeTruthy();
    const token = newReportToken(), hash = await hashReportToken(token);
    ok(await admin.from("report_links").insert({ id: linkId, org_id: org, space_id: A, report_id: id, token_hash: hash, expires_at: "2099-01-01T00:00:00Z" }));
    const stored = await admin.from("report_links").select("*").eq("id", linkId).single(); expect(JSON.stringify(stored.data)).not.toContain(token);
    const publicRead = await admin.rpc("read_report_link", { _hash: hash }); ok(publicRead); expect(JSON.stringify(publicRead.data)).not.toMatch(/private@|SECRET|Meeting Company|staff text/);
    expect((await admin.from("report_links").select("views").eq("id", linkId).single()).data?.views).toBe(1);
    for (const caller of [staff, client]) expect((await caller.rpc("read_report_link", { _hash: hash })).error).toBeTruthy();
    ok(await admin.from("report_links").update({ expires_at: "2020-01-01T00:00:00Z" }).eq("id", linkId)); expect((await admin.rpc("read_report_link", { _hash: hash })).data).toBeNull();
    ok(await admin.from("report_links").update({ expires_at: "2099-01-01T00:00:00Z", revoked_at: new Date().toISOString() }).eq("id", linkId)); expect((await admin.rpc("read_report_link", { _hash: hash })).data).toBeNull();
    ok(await admin.from("report_links").update({ revoked_at: null }).eq("id", linkId));
    const at = new Date(); at.setUTCSeconds(0, 0);
    await admin.from("rate_limits").delete().eq("subject", linkId);
    await Promise.all(Array.from({ length: 60 }, async () => { const result = await admin.rpc("read_report_link_at", { _hash: hash, _at: at.toISOString() }); ok(result); }));
    expect((await admin.rpc("read_report_link_at", { _hash: hash, _at: at.toISOString() })).error).toBeTruthy();
    await admin.from("rate_limits").delete().eq("subject", linkId);
    ok(await staff.rpc("client_report_command", { _action: "schedule", _data: { orgId: org, spaceId: A, cadence: "month", timezone: "UTC" } }));
    expect((await client.from("client_report_schedules").select("*").eq("org_id", org)).data).toEqual([]);
    ok(await admin.from("client_report_schedules").update({ next_due_at: "2026-11-01T08:00:00Z" }).eq("space_id", A));
    const { runClientReportDrafts } = await import("../client-reports.server"); await runClientReportDrafts(new Date("2026-11-12T08:00:00Z"), A); await runClientReportDrafts(new Date("2026-11-12T08:00:00Z"), A);
    const scheduled = await admin.from("client_reports").select("shared_at,schedule_key").eq("org_id", org).not("schedule_key", "is", null); ok(scheduled); expect(scheduled.data).toHaveLength(1); expect(scheduled.data?.[0]?.shared_at).toBeNull();
    expect((await client.from("client_reports").select("id").eq("org_id", org)).data).toEqual([{ id }]);
  } finally {
    await admin.from("rate_limits").delete().eq("subject", linkId);
    await admin.from("client_report_schedules").delete().eq("org_id", org); await admin.from("client_reports").delete().eq("org_id", org);
    await admin.from("prospects").delete().eq("org_id", org); await cleanupWorkFixtureOrgs(admin, [org]);
    for (const id of users) { await admin.from("rate_limits").delete().eq("subject", id); await admin.auth.admin.deleteUser(id); }
  }
}, 180000);