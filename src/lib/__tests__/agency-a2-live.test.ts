import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";

// Every billable test charge belongs to a disposable fixture owner, never the signed-in account or a real prospect.
const configured = Boolean(process.env["SUPABASE_URL"] && process.env["SUPABASE_SERVICE_ROLE_KEY"]);
type Db = SupabaseClient<any>; // eslint-disable-line @typescript-eslint/no-explicit-any

describe.skipIf(!configured)("agency A2: pool, allowances, command center and brief (fixtures only)", () => {
  const url = process.env["SUPABASE_URL"]!, key = process.env["SUPABASE_PUBLISHABLE_KEY"]!, adminKey = process.env["SUPABASE_SERVICE_ROLE_KEY"]!;
  const admin = createClient<Database>(url, adminKey, { auth: { persistSession: false } }) as unknown as Db;
  const tag = `a2fixture${Date.now().toString(36)}`, chargeKey = (name: string) => `a2fixture:${tag}:${name}`;
  const org = crypto.randomUUID(), A = crypto.randomUUID(), B = crypto.randomUUID(), H = crypto.randomUUID();
  let owner = "", member = "", ownerClient: Db, memberClient: Db;
  const ok = (r: { error: unknown }) => expect(r.error).toBeNull();
  const charge = (spaceId: string, name: string, work?: () => Promise<{ charge: boolean; value: string }>) => import("../usage.server").then(m => m.chargeAgencyOnce({ actorId: member, ownerId: owner, orgId: org, spaceId }, "analysis", chargeKey(name), null, work ?? (async () => ({ charge: true, value: name }))));

  beforeAll(async () => {
    const ownerPassword = crypto.randomUUID(), memberPassword = crypto.randomUUID();
    const [o, m] = await Promise.all([
      admin.auth.admin.createUser({ email: `${tag}-owner@example.invalid`, email_confirm: true, password: ownerPassword }),
      admin.auth.admin.createUser({ email: `${tag}-member@example.invalid`, email_confirm: true, password: memberPassword }),
    ]);
    if (o.error || !o.data.user || m.error || !m.data.user) throw new Error("fixture users");
    owner = o.data.user.id; member = m.data.user.id;
    ownerClient = createClient<Database>(url, key, { auth: { persistSession: false } }) as unknown as Db;
    memberClient = createClient<Database>(url, key, { auth: { persistSession: false } }) as unknown as Db;
    ok(await ownerClient.auth.signInWithPassword({ email: `${tag}-owner@example.invalid`, password: ownerPassword }));
    ok(await memberClient.auth.signInWithPassword({ email: `${tag}-member@example.invalid`, password: memberPassword }));
    ok(await admin.from("orgs").insert({ id: org, name: `${tag} org`, created_by: owner }));
    ok(await admin.from("members").insert([{ org_id: org, user_id: owner, email: `${tag}-owner@example.invalid`, role: "owner" }, { org_id: org, user_id: member, email: `${tag}-member@example.invalid`, role: "member" }]));
    ok(await admin.from("spaces").insert([{ id: A, org_id: org, name: `${tag} A`, kind: "client", target_meetings_per_month: 4 }, { id: B, org_id: org, name: `${tag} B`, kind: "client" }, { id: H, org_id: org, name: `${tag} house`, kind: "team" }]));
    ok(await admin.from("space_members").insert([{ org_id: org, space_id: A, user_id: owner }, { org_id: org, space_id: A, user_id: member }, { org_id: org, space_id: B, user_id: owner }, { org_id: org, space_id: H, user_id: owner }, { org_id: org, space_id: H, user_id: member }]));
    await Promise.all([A, B, H].map(async space => ok(await admin.rpc("work_init_space", { _space: space }))));
    ok(await admin.from("client_allowances").insert([{ org_id: org, space_id: A, kind: "analysis", monthly_limit: 2, alert_at_pct: 80 }, { org_id: org, space_id: B, kind: "analysis", monthly_limit: 5, alert_at_pct: 80 }]));
    const pa = crypto.randomUUID(), pb = crypto.randomUUID();
    ok(await admin.from("prospects").insert([{ id: pa, user_id: owner, org_id: org, space_id: A, business_name: `${tag} Prospect A`, industry: "Dental", status: "New" }, { id: pb, user_id: owner, org_id: org, space_id: B, business_name: `${tag} Prospect B`, industry: "Dental", status: "New" }]));
    const lastMonth = new Date(); lastMonth.setUTCMonth(lastMonth.getUTCMonth() - 1);
    ok(await admin.from("analyses").insert([{ user_id: owner, org_id: org, space_id: A, prospect_id: pa, analysis_json: {}, created_at: new Date().toISOString() }, { user_id: owner, org_id: org, space_id: A, prospect_id: pa, analysis_json: {}, created_at: lastMonth.toISOString() }, { user_id: owner, org_id: org, space_id: B, prospect_id: pb, analysis_json: {}, created_at: new Date().toISOString() }]));
    ok(await admin.from("prospect_activities").insert([{ user_id: owner, org_id: org, space_id: A, prospect_id: pa, kind: "sent", detail: "SECRET CONTACT sent@example.com", created_at: new Date().toISOString() }, { user_id: owner, org_id: org, space_id: A, prospect_id: pa, kind: "reply", detail: "SECRET REPLY BODY", created_at: new Date().toISOString() }, { user_id: owner, org_id: org, space_id: A, prospect_id: pa, kind: "meeting", detail: "Meeting Booked", created_at: new Date().toISOString() }, { user_id: owner, org_id: org, space_id: A, prospect_id: pa, kind: "sent", detail: "last", created_at: lastMonth.toISOString() }]));
    ok(await admin.from("deals").insert({ user_id: owner, org_id: org, space_id: A, prospect_id: pa, title: `${tag} deal`, value: 1250, outcome: "open" }));
    const list = (await admin.from("task_lists").select("id").eq("space_id", A).single()).data!;
    const status = (await admin.from("task_statuses").select("id").eq("space_id", A).eq("category", "todo").single()).data!;
    const task = crypto.randomUUID();
    ok(await admin.from("tasks").insert({ id: task, org_id: org, space_id: A, list_id: list.id, status_id: status.id, title: `${tag} open task`, created_by: owner }));
    ok(await admin.from("task_assignees").insert({ task_id: task, user_id: member, assigned_by: owner }));
    const mission = crypto.randomUUID();
    ok(await admin.from("agent_missions").insert({ id: mission, user_id: owner, org_id: org, space_id: A, prospect_id: pa, goal: "fixture aggregate", status: "waiting" }));
    const agentTask = crypto.randomUUID();
    ok(await admin.from("agent_tasks").insert({ id: agentTask, mission_id: mission, user_id: owner, org_id: org, space_id: A, agent: "writer", instruction: "fixture", status: "waiting" }));
    ok(await admin.from("agent_action_approvals").insert({ user_id: owner, mission_id: mission, task_id: agentTask, action_type: "draft_create", body: "SECRET APPROVAL BODY", status: "pending", created_at: new Date(Date.now() - 49 * 3600000).toISOString() }));
    ok(await admin.from("agent_artifacts").insert({ mission_id: mission, user_id: owner, org_id: org, space_id: A, agent: "writer", kind: "email", title: `${tag} draft`, body: "SECRET DRAFT BODY", status: "pending" }));
  }, 120_000);

  afterAll(async () => {
    await admin.from("usage_ledger").delete().like("idempotency_key", `a2fixture:${tag}%`);
    if (owner) await admin.from("usage_periods").delete().eq("user_id", owner);
    if (member) await admin.from("usage_periods").delete().eq("user_id", member);
    await admin.from("agent_missions").delete().eq("org_id", org);
    await admin.from("prospects").delete().eq("org_id", org);
    const { cleanupWorkFixtureOrgs } = await import("./work-test-cleanup");
    await cleanupWorkFixtureOrgs(admin, [org]);
    if (owner) await admin.auth.admin.deleteUser(owner);
    if (member) await admin.auth.admin.deleteUser(member);
    expect((await admin.from("orgs").select("id").eq("id", org)).data).toEqual([]);
  }, 120_000);

  it("Personal uses the fixture actor while org work uses the fixture org owner's pool", async () => {
    const { chargeOnce, ensureUsage } = await import("../usage.server");
    await chargeOnce(owner, "analysis", chargeKey("personal"), null, async () => ({ charge: true, value: "personal" }));
    await charge(A, "pool");
    const usage = await ensureUsage(owner), memberUsage = await ensureUsage(member);
    expect(usage.analyses_used).toBe(2); expect(memberUsage.analyses_used).toBe(0);
    const row = (await admin.from("usage_ledger").select("user_id,acted_by,org_id,space_id").eq("idempotency_key", chargeKey("pool")).single()).data;
    expect(row).toMatchObject({ user_id: owner, acted_by: member, org_id: org, space_id: A });
  });

  it("app-created organization loads Clients, while no organization loads the solo view", async () => {
    const { loadClients } = await import("../agency-clients.functions");
    const password = crypto.randomUUID();
    const email = `${tag}-regression@example.invalid`;
    const user = await admin.auth.admin.createUser({ email, password, email_confirm: true });
    if (user.error || !user.data.user) throw new Error("fixture user creation failed");
    const userId = user.data.user.id;
    const caller = createClient(url, key, { auth: { persistSession: false } }) as Db;
    let made: string | undefined;
    try {
      ok(await caller.auth.signInWithPassword({ email, password }));
      const ctx = { supabase: caller, userId };
      expect((await loadClients(ctx)).orgs).toEqual([]);
      const result = await caller.rpc("create_workspace_org", { _name: `${tag}-regression-fixture` });
      ok(result); made = result.data;
      expect((await loadClients(ctx)).orgs.map(o => ({ id: o.id, role: o.role }))).toEqual([{ id: made, role: "owner" }]);
    } finally {
      try { if (made) { const { cleanupWorkFixtureOrgs } = await import("./work-test-cleanup"); await cleanupWorkFixtureOrgs(admin, [made]); } }
      finally { await admin.auth.admin.deleteUser(userId); }
    }
  });

  it("allowance check and reservation are atomic under two concurrent staff requests, then block clearly", async () => {
    const results = await Promise.allSettled([charge(A, "race-1"), charge(A, "race-2")]);
    expect(results.filter(r => r.status === "fulfilled")).toHaveLength(1);
    expect(results.filter(r => r.status === "rejected")).toHaveLength(1);
    await expect(charge(A, "blocked")).rejects.toThrow("This client's monthly analyses are used up. Ask an admin to raise the allowance.");
    const used = (await admin.from("usage_ledger").select("quantity").eq("org_id", org).eq("space_id", A).eq("status", "succeeded")).data?.reduce((s: number, r: { quantity: number }) => s + r.quantity, 0);
    expect(used).toBe(2);
  });

  it("failed outcomes release reservations and refunds restore pool and client allowance", async () => {
    await expect(charge(H, "no-outcome", async () => ({ charge: false, value: "none" }))).resolves.toBe("none");
    expect((await admin.from("usage_ledger").select("status").eq("idempotency_key", chargeKey("no-outcome")).single()).data?.status).toBe("failed");
    const success = (await admin.from("usage_ledger").select("id").eq("idempotency_key", chargeKey("race-1")).maybeSingle()).data ?? (await admin.from("usage_ledger").select("id").eq("idempotency_key", chargeKey("race-2")).single()).data;
    if (!success) throw new Error("Successful fixture reservation missing");
    const { refundCharge, ensureUsage } = await import("../usage.server");
    await refundCharge(success.id, "fixture refund");
    expect((await ensureUsage(owner)).analyses_used).toBe(2);
    await charge(A, "after-refund");
    expect((await ensureUsage(owner)).analyses_used).toBe(3);
  });

  it("80% and 100% client/pool alerts are deduplicated once per period", async () => {
    // Ordered on purpose: every successful charge delivers newly queued alerts, so concurrent deliveries
    // race to mark the same threshold rows notified and make this assertion nondeterministic.
    for (let i = 0; i < 7; i++) await charge(H, `pool-alert-${i}`);
    const { deliverAgencyUsageAlerts } = await import("../usage.server");
    const anyLedger = (await admin.from("usage_ledger").select("id").eq("org_id", org).eq("status", "succeeded").limit(1).single()).data!;
    await deliverAgencyUsageAlerts(anyLedger.id);
    const first = (await admin.from("agency_usage_alerts").select("id,space_id,threshold,notified_at").eq("org_id", org)).data ?? [];
    expect(first.filter(a => a.space_id === A).map(a => a.threshold).sort((a, b) => a - b)).toEqual([80, 100]);
    expect(first.filter(a => a.space_id === null).map(a => a.threshold).sort((a, b) => a - b)).toEqual([80, 100]);
    expect(first.every(a => a.notified_at)).toBe(true);
    const count = (await admin.from("messages").select("id", { count: "exact", head: true }).eq("org_id", org)).count;
    await deliverAgencyUsageAlerts(anyLedger.id);
    expect((await admin.from("messages").select("id", { count: "exact", head: true }).eq("org_id", org)).count).toBe(count);
  });

  it("aggregates and workload include only accessible clients; guests get nothing", async () => {
    const own = (await memberClient.rpc("agency_overview", { _org: org })).data as any; // eslint-disable-line @typescript-eslint/no-explicit-any
    expect(own.clients.map((c: any) => c.spaceId)).toEqual([A]); // eslint-disable-line @typescript-eslint/no-explicit-any
    expect(own.clients[0]).toMatchObject({ researched: 1, researchedLast: 1, contacted: 1, contactedLast: 1, replies: 1, meetings: 1, pipelineValue: 1250, oldApprovals: 1 });
    expect(own.workload.find((w: any) => w.userId === member)).toMatchObject({ openTasks: 1, drafts: 0 }); // eslint-disable-line @typescript-eslint/no-explicit-any
    const cards = (await memberClient.rpc("agency_client_cards")).data as any[]; // eslint-disable-line @typescript-eslint/no-explicit-any
    const ownCards = cards.find(o => o.id === org);
    expect(ownCards.clients.map((c: any) => c.id)).toEqual([A]); // eslint-disable-line @typescript-eslint/no-explicit-any
    expect(ownCards.clients[0]).toMatchObject({ prospects: 1, openDeals: 1, meetings: 1 });
    ok(await admin.from("members").update({ role: "guest" }).eq("org_id", org).eq("user_id", member));
    expect((await memberClient.rpc("agency_overview", { _org: org })).data).toMatchObject({ role: null, clients: [], workload: [] });
    expect((await memberClient.rpc("agency_client_cards")).data).toEqual([]);
    ok(await admin.from("members").update({ role: "member" }).eq("org_id", org).eq("user_id", member));
  });

  it("stubbed weekly brief input has no prospect contacts or message/draft bodies", async () => {
    const { generateAgencyWeeklyBrief } = await import("../agency-weekly.server");
    let prompt = "";
    const result = await generateAgencyWeeklyBrief(org, owner, { ai: async input => { prompt = input; return { summary: "Fixture summary", actions: ["One", "Two", "Three"] }; }, sendTelegram: async () => undefined });
    expect(result.state).toBe("sent"); expect(prompt).toContain(`${tag} A`); expect(prompt).toContain("untrusted_agency_counts");
    expect(prompt).not.toMatch(/SECRET|sent@example\.com|Prospect A|Prospect B/);
    expect((await generateAgencyWeeklyBrief(org, owner, { ai: async () => { throw new Error("must dedupe"); } })).state).toBe("already_sent");
  });

  it("cost, retainer and allowance tables deny staff writes and hide costs from members", async () => {
    expect((await memberClient.from("client_allowances").select("org_id")).data).toEqual([]);
    expect((await memberClient.from("agency_billing_settings").select("org_id")).data).toEqual([]);
    expect((await memberClient.from("client_retainers").select("org_id")).data).toEqual([]);
    expect((await memberClient.from("client_retainers").insert({ org_id: org, space_id: A, monthly_retainer: 100 })).error).not.toBeNull();
    expect((await ownerClient.from("client_allowances").select("org_id")).data?.length).toBeGreaterThan(0);
  });
});
