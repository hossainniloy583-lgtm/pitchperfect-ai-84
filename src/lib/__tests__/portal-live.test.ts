import { it, expect } from "vitest";
import { createClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import { bodyHash } from "../verify/verify";
import { cleanupWorkFixtureOrgs } from "./work-test-cleanup";

const configured = Boolean(process.env["SUPABASE_URL"] && process.env["SUPABASE_SERVICE_ROLE_KEY"]);
it.skipIf(!configured)("A3 snapshots: staff share, guest isolation, hash binding, critical gate and body-free notices", async () => {
  const url = process.env["SUPABASE_URL"], key = process.env["SUPABASE_PUBLISHABLE_KEY"], service = process.env["SUPABASE_SERVICE_ROLE_KEY"];
  if (!url || !key || !service) throw new Error("Configuration missing");
  const admin = createClient<Database>(url, service, { auth: { persistSession: false } });
  const tag = `a3-${crypto.randomUUID()}-fixture`, org = crypto.randomUUID(), A = crypto.randomUUID(), B = crypto.randomUUID();
  const users: string[] = [], callers: ReturnType<typeof createClient<Database>>[] = [];
  const ok = (r: { error: unknown }) => expect(r.error).toBeNull();
  const denied = (r: { error: unknown }) => expect(r.error).toBeTruthy();
  try {
    for (const role of ["owner", "guest"] as const) {
      const email = `${tag}-${role}@example.invalid`, password = crypto.randomUUID();
      const result = await admin.auth.admin.createUser({ email, password, email_confirm: true });
      if (!result.data.user) throw new Error("Fixture user creation failed");
      users.push(result.data.user.id);
      const caller = createClient<Database>(url, key, { auth: { persistSession: false } });
      ok(await caller.auth.signInWithPassword({ email, password })); callers.push(caller);
    }
    const [owner, guest] = users, [staff, client] = callers;
    if (!owner || !guest || !staff || !client) throw new Error("Fixture users missing");
    ok(await admin.from("orgs").insert({ id: org, name: tag, created_by: owner }));
    ok(await admin.from("members").insert([{ org_id: org, user_id: owner, email: "owner@example.invalid", role: "owner" }, { org_id: org, user_id: guest, email: "guest@example.invalid", role: "guest" }]));
    ok(await admin.from("spaces").insert([{ id: A, org_id: org, name: "Client A", kind: "client" }, { id: B, org_id: org, name: "Client B", kind: "client" }]));
    ok(await admin.from("space_members").insert([{ org_id: org, space_id: A, user_id: owner }, { org_id: org, space_id: A, user_id: guest }]));
    ok(await admin.rpc("work_init_space", { _space: A })); ok(await admin.rpc("work_init_space", { _space: B }));
    const pa = crypto.randomUUID(), pb = crypto.randomUUID(), d1 = crypto.randomUUID(), d2 = crypto.randomUUID(), bad = crypto.randomUUID();
    ok(await admin.from("prospects").insert([{ id: pa, user_id: owner, org_id: org, space_id: A, business_name: "Shared Company", industry: "Dental", notes: "SECRET INTERNAL NOTE", top_opportunity: "A factual opportunity", opportunity_score: 80 }, { id: pb, user_id: owner, org_id: org, space_id: B, business_name: "FOREIGN COMPANY", industry: "Dental" }]));
    ok(await admin.from("contacts").insert({ user_id: owner, org_id: org, space_id: A, prospect_id: pa, full_name: "Private Contact", email: "secret@example.invalid" }));
    for (const [id, content] of [[d1, "Subject: Hello\nCan we discuss your website?"], [d2, "Can we arrange a call?"], [bad, "Guaranteed impossible claim"]] as const) {
      ok(await admin.from("outreach_messages").insert({ id, user_id: owner, org_id: org, space_id: A, prospect_id: pa, channel: id === d1 ? "email" : id === d2 ? "linkedin" : "whatsapp", content }));
      const v = await admin.from("verifications").insert({ user_id: owner, org_id: org, space_id: A, source_kind: "outreach_message", source_id: id, prospect_id: pa, kind: "email", title: "Fixture review", body_hash: await bodyHash(content), verdict: "pass", version: 1 }).select("id").single(); ok(v);
      if (id === bad && v.data) ok(await admin.from("verification_findings").insert({ verification_id: v.data.id, user_id: owner, sentence: content, rule: "unsupported_claim", severity: "critical", reason: "fixture", origin: "rule" }));
    }
    const share = (kind: "leads" | "drafts", ids: string[]) => staff.rpc("client_portal_command", { _action: "share", _data: { orgId: org, spaceId: A, kind, ids, includeContacts: false } });
    denied(await share("drafts", [bad]));
    denied(await share("leads", [pb]));
    ok(await share("leads", [pa])); ok(await share("drafts", [d1, d2]));
    const hidden = await admin.from("client_share_requests").insert({ org_id: org, space_id: A, created_by: owner, kind: "leads", title: "UNSHARED" }).select("id").single(); ok(hidden);
    const foreign = await admin.from("client_share_requests").insert({ org_id: org, space_id: B, created_by: owner, kind: "leads", title: "FOREIGN", shared_at: new Date().toISOString() }).select("id").single(); ok(foreign);
    if (!hidden.data || !foreign.data) throw new Error("Isolation request fixtures missing");
    const unsharedItem = crypto.randomUUID(), foreignItem = crypto.randomUUID();
    ok(await admin.from("client_share_items").insert([{ id: unsharedItem, request_id: hidden.data.id, org_id: org, space_id: A, source_id: pa, snapshot: { company: "UNSHARED ITEM" } }, { id: foreignItem, request_id: foreign.data.id, org_id: org, space_id: B, source_id: pb, snapshot: { company: "FOREIGN ITEM" } }]));
    for (const id of [unsharedItem, foreignItem]) {
      const direct = await client.from("client_share_items").select("*").eq("id", id); ok(direct); expect(direct.data).toEqual([]);
    }
    for (const table of ["prospects", "analyses", "outreach_messages", "contacts", "prospect_notes", "prospect_activities", "deals", "leads", "verifications"] as const) {
      const result = await client.from(table).select("id").eq("org_id", org); ok(result); expect(result.data).toEqual([]);
    }
    denied(await client.from("client_share_items").update({ decision: "approved" }));
    expect((await client.from("client_share_requests").select("title").eq("org_id", org)).data?.map(r => r.title).sort()).toEqual(["Lead list", "Outreach drafts"]);
    const visible = await client.from("client_share_items").select("*").eq("org_id", org); ok(visible);
    expect(JSON.stringify(visible.data)).not.toMatch(/secret@example|SECRET INTERNAL|FOREIGN/);
    const first = visible.data?.find(i => i.source_id === d1), second = visible.data?.find(i => i.source_id === d2), lead = visible.data?.find(i => i.source_id === pa);
    if (!first || !second || !lead) throw new Error("Snapshots missing");
    denied(await client.rpc("client_portal_command", { _action: "decide", _data: { itemId: second.id, decision: "rejected", comment: " " } }));
    ok(await client.rpc("client_portal_command", { _action: "decide", _data: { itemId: first.id, decision: "approved" } }));
    ok(await client.rpc("client_portal_command", { _action: "decide", _data: { itemId: second.id, decision: "rejected", comment: "Please change the opening" } }));
    ok(await client.rpc("client_portal_command", { _action: "approve_all", _data: { requestId: lead.request_id } }));
    expect((await admin.from("outreach_messages").select("client_approval_hash").eq("id", d1).single()).data?.client_approval_hash).toBe(first.body_hash);
    expect((await staff.from("notifications").select("kind,subject_type").eq("org_id", org)).data?.length).toBeGreaterThanOrEqual(3);
    expect((await staff.from("task_comments").select("body,internal").eq("org_id", org)).data).toContainEqual({ body: "Please change the opening", internal: true });
    expect((await client.from("task_comments").select("body").eq("org_id", org)).data).toEqual([]);
    ok(await admin.from("outreach_messages").update({ content: "Edited after approval" }).eq("id", d1));
    expect((await admin.from("outreach_messages").select("client_approval_hash").eq("id", d1).single()).data?.client_approval_hash).toBeNull();
    expect((await client.from("client_share_items").select("decision").eq("id", first.id).single()).data?.decision).toBe("invalidated");
    const { loadPortalHome } = await import("../portal.server");
    const home = await loadPortalHome(client, guest);
    expect(home?.space.id).toBe(A); expect(home?.requests.length).toBe(2);
  } catch (error) {
    console.error("Portal fixture step failed", error);
    throw error;
  } finally {
    try { await admin.from("verifications").delete().eq("org_id", org); await admin.from("prospects").delete().eq("org_id", org); await cleanupWorkFixtureOrgs(admin, [org]); }
    finally { for (const id of users) { await admin.from("rate_limits").delete().eq("subject", id); await admin.auth.admin.deleteUser(id); } }
  }
}, 180000);