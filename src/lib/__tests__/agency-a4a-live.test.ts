import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";

const sessionPath = `${homedir()}/.cache/lovable-auth/session.json`;
const session = process.env["LOVABLE_BROWSER_SUPABASE_SESSION_JSON"] || (existsSync(sessionPath) ? JSON.stringify(JSON.parse(readFileSync(sessionPath, "utf8")).session) : undefined);
type Db = SupabaseClient<any>; // eslint-disable-line @typescript-eslint/no-explicit-any

// A4a uses disposable agencies and users only. No real prospects, reports, drafts or credits are touched.
describe.skipIf(!session)("agency A4a operations (fixtures only)", () => {
  const s = session ? JSON.parse(session) as { access_token: string; user: { id: string } } : null;
  const url = process.env["SUPABASE_URL"]!, key = process.env["SUPABASE_PUBLISHABLE_KEY"]!, adminKey = process.env["SUPABASE_SERVICE_ROLE_KEY"]!;
  const client = createClient(url, key, { auth: { persistSession: false }, global: { headers: { Authorization: `Bearer ${s?.access_token}` } } }) as Db;
  const admin = createClient(url, adminKey, { auth: { persistSession: false } }) as Db;
  const uid = s?.user.id ?? "", tag = `a4afixture${Date.now().toString(36)}`, org = crypto.randomUUID(), A = crypto.randomUUID(), B = crypto.randomUUID();
  let member = "", password = "", memberClient: Db;
  const ok = (r: { error: unknown }) => expect(r.error).toBeNull();
  const role = async (value: string) => ok(await admin.from("members").update({ role: value }).eq("org_id", org).eq("user_id", uid));
  const input = (spaceId: string, name: string) => ({ orgId: org, spaceId, name, description: "Fixture", icp: `${name} ICP`, offerAngle: `${name} angle`, tone: "Direct", bannedClaims: ["guaranteed results"], channelMix: ["email"], steps: [{ agent_id: "researcher", instruction: "Research observed evidence" }] });

  beforeAll(async () => {
    if (!s) return;
    password = crypto.randomUUID();
    const made = await admin.auth.admin.createUser({ email: `${tag}-member@example.invalid`, email_confirm: true, password });
    if (made.error || !made.data.user) throw new Error("fixture user");
    member = made.data.user.id;
    memberClient = createClient(url, key, { auth: { persistSession: false } }) as Db;
    ok(await memberClient.auth.signInWithPassword({ email: `${tag}-member@example.invalid`, password }));
    ok(await admin.from("orgs").insert({ id: org, name: `${tag} agency`, created_by: uid }));
    ok(await admin.from("members").insert([{ org_id: org, user_id: uid, email: `${tag}-owner@example.invalid`, role: "owner" }, { org_id: org, user_id: member, email: `${tag}-member@example.invalid`, role: "member" }]));
    ok(await admin.from("spaces").insert([{ id: A, org_id: org, name: `${tag} A`, kind: "client" }, { id: B, org_id: org, name: `${tag} B`, kind: "client" }]));
    ok(await admin.from("space_members").insert([{ org_id: org, space_id: A, user_id: uid }, { org_id: org, space_id: A, user_id: member }]));
  }, 120_000);

  afterAll(async () => {
    if (!s) return;
    await admin.from("agent_playbooks").delete().eq("org_id", org);
    await admin.from("agent_playbooks").delete().eq("user_id", uid).like("name", `${tag}%`);
    await admin.from("rate_limits").delete().eq("subject", uid).in("action", ["write", "heavy_write", "approval_write", "report_write", "portal_write", "guardrail_write"]);
    await admin.from("agent_missions").delete().eq("org_id", org);
    await admin.from("prospects").delete().eq("org_id", org);
    const removed = await admin.from("orgs").delete().eq("id", org);
    expect(removed.error).toBeNull();
    if (member) await admin.auth.admin.deleteUser(member);
    expect((await admin.from("orgs").select("id").eq("id", org)).data).toEqual([]);
  }, 120_000);

  it("playbooks stay isolated by client and Personal, with manager+ edit roles", async () => {
    for (const value of ["member", "guest"] as const) {
      await role(value);
      expect((await client.rpc("agency_playbook_command", { _action: "save", _data: input(A, `${tag} forbidden`) })).error?.message).toMatch(/owners, admins and managers/);
    }
    for (const value of ["owner", "admin", "manager"] as const) {
      await role(value);
      const result = await client.rpc("agency_playbook_command", { _action: "save", _data: input(A, `${tag} ${value}`) });
      ok(result);
    }
    await role("owner");
    ok(await client.rpc("agency_playbook_command", { _action: "save", _data: input(B, `${tag} B`) }));
    ok(await admin.from("agent_playbooks").insert({ user_id: uid, name: `${tag} Personal`, icp: "PERSONAL ONLY", steps: [{ agent_id: "researcher", instruction: "Personal" }] }));
    const { loadClientPlaybook, clientPlaybookPrompt } = await import("../client-playbooks.server");
    const a = await loadClientPlaybook({ kind: "client", orgId: org, spaceId: A });
    const b = await loadClientPlaybook({ kind: "client", orgId: org, spaceId: B });
    expect(a?.icp).toBe(`${tag} manager ICP`);
    expect(b?.icp).toBe(`${tag} B ICP`);
    expect(await clientPlaybookPrompt({ kind: "personal" })).toBe("");
    expect(await clientPlaybookPrompt({ kind: "client", orgId: org, spaceId: A })).not.toContain("PERSONAL ONLY");
    expect(await clientPlaybookPrompt({ kind: "client", orgId: org, spaceId: A })).not.toContain(`${tag} B ICP`);
    expect((await memberClient.from("agent_playbooks").select("name").eq("org_id", org)).data?.map((p: { name: string }) => p.name)).toEqual([`${tag} manager`]);
    expect((await memberClient.rpc("agency_playbook_command", { _action: "save", _data: input(A, `${tag} member`) })).error?.message).toMatch(/owners, admins and managers/);
  });

  it("revokes org playbook and version reads when their creator leaves", async () => {
    const email = `${tag}-exmember@example.invalid`, exPassword = crypto.randomUUID();
    const made = await admin.auth.admin.createUser({ email, email_confirm: true, password: exPassword });
    if (made.error || !made.data.user) throw new Error("ex-member fixture");
    const exMember = made.data.user.id;
    const exClient = createClient(url, key, { auth: { persistSession: false } }) as Db;
    let playbookId = "";
    try {
      ok(await exClient.auth.signInWithPassword({ email, password: exPassword }));
      ok(await admin.from("members").insert({ org_id: org, user_id: exMember, email, role: "manager" }));
      ok(await admin.from("space_members").insert({ org_id: org, space_id: A, user_id: exMember }));
      const saved = await exClient.rpc("agency_playbook_command", { _action: "save", _data: input(A, `${tag} ex-member`) });
      ok(saved); if (!saved.data) throw new Error("playbook result missing");
      playbookId = saved.data.id as string;
      ok(await exClient.rpc("agency_playbook_command", { _action: "save", _data: { ...input(A, `${tag} ex-member`), id: playbookId } }));
      expect((await exClient.from("playbook_versions").select("id").eq("playbook_id", playbookId)).data).toHaveLength(1);

      ok(await admin.from("space_members").delete().eq("org_id", org).eq("space_id", A).eq("user_id", exMember));
      ok(await admin.from("members").delete().eq("org_id", org).eq("user_id", exMember));
      expect((await exClient.from("agent_playbooks").select("id").eq("id", playbookId)).data).toEqual([]);
      expect((await exClient.from("playbook_versions").select("id").eq("playbook_id", playbookId)).data).toEqual([]);
    } finally {
      await admin.from("space_members").delete().eq("org_id", org).eq("user_id", exMember);
      await admin.from("members").delete().eq("org_id", org).eq("user_id", exMember);
      if (playbookId) await admin.from("agent_playbooks").delete().eq("id", playbookId);
      await admin.auth.admin.deleteUser(exMember);
    }
  }, 120_000);

  it("runs manager then client approval, binds hashes and resets edited snapshots", async () => {
    const guestEmail = `${tag}-guest@example.invalid`, guestPassword = crypto.randomUUID();
    const made = await admin.auth.admin.createUser({ email: guestEmail, email_confirm: true, password: guestPassword });
    if (made.error || !made.data.user) throw new Error("guest fixture");
    const guest = made.data.user.id;
    const guestClient = createClient(url, key, { auth: { persistSession: false } }) as Db;
    const prospect = crypto.randomUUID(), draft = crypto.randomUUID();
    try {
      ok(await guestClient.auth.signInWithPassword({ email: guestEmail, password: guestPassword }));
      ok(await admin.from("members").insert({ org_id: org, user_id: guest, email: guestEmail, role: "guest" }));
      ok(await admin.from("space_members").insert({ org_id: org, space_id: A, user_id: guest }));
      ok(await admin.rpc("work_init_space", { _space: A }));
      ok(await client.rpc("client_approval_command", { _action: "settings", _data: { orgId: org, spaceId: A, managerReviewFor: ["outreach", "leads", "reports"] } }));
      expect((await memberClient.rpc("client_approval_command", { _action: "settings", _data: { orgId: org, spaceId: A, managerReviewFor: [] } })).error?.message).toMatch(/Manager or admin/);
      ok(await admin.from("prospects").insert({ id: prospect, user_id: member, org_id: org, space_id: A, business_name: `${tag} Lead`, industry: "Dental" }));
      const content = "Subject: Fixture\nA factual invitation";
      ok(await admin.from("outreach_messages").insert({ id: draft, user_id: member, org_id: org, space_id: A, prospect_id: prospect, channel: "email", content }));
      const { bodyHash } = await import("../verify/verify");
      ok(await admin.from("verifications").insert({ user_id: member, org_id: org, space_id: A, source_kind: "outreach_message", source_id: draft, prospect_id: prospect, kind: "email", title: "Fixture", body_hash: await bodyHash(content), verdict: "pass", version: 1 }));
      const shared = await memberClient.rpc("client_portal_command", { _action: "share", _data: { orgId: org, spaceId: A, kind: "drafts", ids: [draft], includeContacts: false } });
      ok(shared); if (!shared.data) throw new Error("share result missing"); expect(shared.data.state).toBe("pending_manager");
      const requestId = shared.data.id as string;
      expect((await guestClient.from("client_share_requests").select("id").eq("id", requestId)).data).toEqual([]);
      expect((await memberClient.rpc("client_approval_command", { _action: "decide_request", _data: { requestId, decision: "approved" } })).error?.message).toMatch(/Manager or admin/);
      ok(await client.rpc("client_approval_command", { _action: "decide_request", _data: { requestId, decision: "approved" } }));
      expect((await guestClient.from("client_share_requests").select("status").eq("id", requestId).single()).data?.status).toBe("pending");
      ok(await guestClient.rpc("client_portal_command", { _action: "approve_all", _data: { requestId } }));
      ok(await admin.from("outreach_messages").update({ content: `${content}\nEdited` }).eq("id", draft));
      expect((await admin.from("client_share_requests").select("status").eq("id", requestId).single()).data?.status).toBe("invalidated");

      const leadShare = await memberClient.rpc("client_portal_command", { _action: "share", _data: { orgId: org, spaceId: A, kind: "leads", ids: [prospect], includeContacts: false } });
      ok(leadShare); if (!leadShare.data) throw new Error("lead share result missing");
      ok(await admin.from("prospects").update({ business_name: `${tag} Changed Lead` }).eq("id", prospect));
      expect((await admin.from("client_share_requests").select("status").eq("id", leadShare.data.id).single()).data?.status).toBe("invalidated");
      expect((await client.rpc("client_approval_command", { _action: "decide_request", _data: { requestId: leadShare.data.id, decision: "approved" } })).error?.message).toMatch(/waiting/);

      const report = await memberClient.rpc("client_report_command", { _action: "create", _data: { orgId: org, spaceId: A, periodKind: "week", start: "2026-10-01", end: "2026-10-08", highlights: "Fixture", includeMeetings: false } });
      ok(report); if (!report.data) throw new Error("report result missing");
      const staged = await memberClient.rpc("client_report_command", { _action: "share", _data: { reportId: report.data.id } });
      ok(staged); expect(staged.data.state).toBe("pending_manager");
      expect((await memberClient.rpc("client_approval_command", { _action: "decide_report", _data: { reportId: report.data.id, decision: "approved" } })).error?.message).toMatch(/Manager or admin/);
      ok(await client.rpc("client_approval_command", { _action: "decide_report", _data: { reportId: report.data.id, decision: "approved" } }));
      expect((await guestClient.from("client_reports").select("id").eq("id", report.data.id)).data).toHaveLength(1);
    } finally {
      await admin.from("verifications").delete().eq("org_id", org);
      await admin.from("prospects").delete().eq("org_id", org);
      await admin.from("rate_limits").delete().eq("subject", guest);
      await admin.auth.admin.deleteUser(guest);
    }
  }, 180_000);

  it("enforces client guardrail overrides, budgets and kill switch beneath org locks", async () => {
    const mission = crypto.randomUUID();
    expect((await memberClient.rpc("client_guardrail_command", { _action: "save", _data: { orgId: org, spaceId: A, autonomy: {}, dailySendCap: 50, dailyCreditBudget: 100, killSwitch: true } })).error?.message).toMatch(/Manager or admin/);
    ok(await client.rpc("client_guardrail_command", { _action: "save", _data: { orgId: org, spaceId: A, autonomy: { research: "auto" }, dailySendCap: 50, dailyCreditBudget: 100, killSwitch: true } }));
    ok(await admin.from("agent_missions").insert({ id: mission, user_id: uid, org_id: org, space_id: A, kind: "mission", title: `${tag} guard`, goal: "Fixture", status: "running" }));
    const { enforceAction, GuardrailStop } = await import("../agents/guardrails.server");
    const stopped = await enforceAction(uid, mission, "researcher", "research").catch((error: unknown) => error);
    expect(stopped).toBeInstanceOf(GuardrailStop); expect((stopped as InstanceType<typeof GuardrailStop>).rule).toBe("client_kill_switch");
    const hardLock = await enforceAction(uid, mission, "researcher", "delete_data").catch((error: unknown) => error);
    expect((hardLock as InstanceType<typeof GuardrailStop>).rule).toBe("agent_delete_locked");
    ok(await client.rpc("client_guardrail_command", { _action: "save", _data: { orgId: org, spaceId: A, autonomy: { research: "never" }, dailySendCap: 50, dailyCreditBudget: 100, killSwitch: false } }));
    const never = await enforceAction(uid, mission, "researcher", "research").catch((error: unknown) => error);
    expect((never as InstanceType<typeof GuardrailStop>).rule).toBe("research:never");
    ok(await client.rpc("client_guardrail_command", { _action: "save", _data: { orgId: org, spaceId: A, autonomy: { research: "auto" }, dailySendCap: 50, dailyCreditBudget: 0, killSwitch: false } }));
    const budget = await enforceAction(uid, mission, "researcher", "research", { aiStep: true }).catch((error: unknown) => error);
    expect((budget as InstanceType<typeof GuardrailStop>).rule).toBe("client_credit_budget");
    const audit = await client.from("client_guardrail_audit").select("actor_id,changed_fields").eq("org_id", org).eq("space_id", A);
    ok(audit); expect(audit.data?.length).toBe(3); expect(audit.data?.every((row: { actor_id: string }) => row.actor_id === uid)).toBe(true);
    expect(JSON.stringify(audit.data)).not.toContain("Fixture");
  }, 120_000);

  it("calculates SLA risk from overdue replies, meetings and report cadence", async () => {
    const prospect = crypto.randomUUID();
    expect((await memberClient.rpc("client_sla_command", { _action: "save", _data: { orgId: org, spaceId: B, replyWithinHours: 24, reportCadence: "week" } })).error?.message).toMatch(/Manager or admin/);
    ok(await client.rpc("client_sla_command", { _action: "save", _data: { orgId: org, spaceId: B, replyWithinHours: 24, reportCadence: "week" } }));
    ok(await admin.from("prospects").insert({ id: prospect, user_id: uid, org_id: org, space_id: B, business_name: `${tag} SLA`, industry: "Dental" }));
    ok(await admin.from("prospect_activities").insert({ user_id: uid, org_id: org, space_id: B, prospect_id: prospect, kind: "reply", detail: "PRIVATE FIXTURE BODY", created_at: new Date(Date.now() - 48 * 3600000).toISOString() }));
    const result = await client.rpc("agency_sla_cards", { _org: org });
    const brief = await (await import("../agency-weekly.server")).agencyBriefFor(admin, org, uid);
    await admin.from("prospects").delete().eq("id", prospect);
    ok(result);
    const row = (result.data as any[]).find((r: { spaceId: string }) => r.spaceId === B); // eslint-disable-line @typescript-eslint/no-explicit-any
    expect(row.atRisk).toBe(true); expect(row.overdueReplies).toBe(1); expect(row.replyWithinHours).toBe(24); expect(row.reportDue).toBe(true);
    expect(row.reasons).toContain("1 reply overdue (24 h target)"); expect(JSON.stringify(row)).not.toContain("PRIVATE FIXTURE BODY");
    expect(brief.find(c => c.name === `${tag} B`)?.reasons).toContain("1 reply overdue (24 h target)");
  }, 120_000);
});
