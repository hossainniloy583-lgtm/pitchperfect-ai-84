import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";

// Agency A1a live checks on FIXTURE orgs only (never the user's real prospects or credits): one-owner CHECKs, the
// child-scope guard, the role matrix, client/cross-org/personal isolation, client knowledge context and the move tool.
// Other roles are simulated by changing the signed-in test user's role in the fixture org; a fixture auth user owns
// the "someone else's personal data" rows and is deleted afterwards.
const sessionPath = `${homedir()}/.cache/lovable-auth/session.json`;
const session = process.env["LOVABLE_BROWSER_SUPABASE_SESSION_JSON"] || (existsSync(sessionPath) ? JSON.stringify(JSON.parse(readFileSync(sessionPath, "utf8")).session) : undefined);

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Db = SupabaseClient<any>;
const CORE = ["prospects", "analyses", "outreach_messages", "prospect_notes", "prospect_activities", "deals", "contacts", "signals", "verifications", "agent_missions", "agent_tasks", "agent_messages", "agent_artifacts"] as const;
const ROLES = ["owner", "admin", "manager", "member", "guest"] as const;

describe.skipIf(!session)("agency A1a: scope, isolation and move (fixtures only)", () => {
  const s = session ? (JSON.parse(session) as { access_token: string; user: { id: string } }) : null;
  const url = process.env["SUPABASE_URL"]!, key = process.env["SUPABASE_PUBLISHABLE_KEY"]!, adminKey = process.env["SUPABASE_SERVICE_ROLE_KEY"]!;
  const client = createClient<Database>(url, key, { auth: { persistSession: false }, global: { headers: { Authorization: `Bearer ${s?.access_token}` } } }) as unknown as Db;
  const admin = createClient<Database>(url, adminKey, { auth: { persistSession: false } }) as unknown as Db;
  const uid = s?.user.id ?? "";
  const tag = `a1afixture${Date.now().toString(36)}`;
  const org = crypto.randomUUID(), foreign = crypto.randomUUID();
  const A = crypto.randomUUID(), B = crypto.randomUUID(), F = crypto.randomUUID();
  const ids: Record<string, string> = {};
  let other = "";
  const ok = (r: { error: unknown }) => expect(r.error).toBeNull();
  const setRole = async (role: string) => ok(await admin.from("members").update({ role }).eq("org_id", org).eq("user_id", uid));
  const ctx = () => ({ supabase: client, userId: uid });
  const sA = { orgId: org, spaceId: A }, sB = { orgId: org, spaceId: B };

  /** A prospect with one row in every child table, created directly in its final scope (as the server would). */
  async function seed(name: string, owner: string, scope: { org_id: string | null; space_id: string | null }) {
    const p = crypto.randomUUID(), m = crypto.randomUUID();
    const o = { user_id: owner, ...scope };
    ok(await admin.from("prospects").insert({ id: p, ...o, business_name: `${tag} ${name}`, industry: "Dental" }));
    ok(await admin.from("analyses").insert({ ...o, prospect_id: p, analysis_json: {} }));
    ok(await admin.from("outreach_messages").insert({ ...o, prospect_id: p, channel: "email", content: `${name} draft` }));
    ok(await admin.from("prospect_notes").insert({ ...o, prospect_id: p, content: `${name} note` }));
    ok(await admin.from("prospect_activities").insert({ ...o, prospect_id: p, kind: "note", detail: "fixture" }));
    ok(await admin.from("deals").insert({ ...o, prospect_id: p, title: `${name} deal` }));
    ok(await admin.from("contacts").insert({ ...o, prospect_id: p, full_name: `${name} contact` }));
    ok(await admin.from("signals").insert({ ...o, prospect_id: p, kind: "hiring", summary: "fixture", source_url: "https://example.invalid", checked_at: new Date().toISOString(), dedupe_key: `${tag}-${p}`, confidence: "low" }));
    ok(await admin.from("agent_missions").insert({ id: m, ...o, prospect_id: p, goal: "fixture", status: "completed" }));
    ok(await admin.from("agent_tasks").insert({ ...o, mission_id: m, agent: "researcher", instruction: "fixture", status: "completed" }));
    ok(await admin.from("agent_messages").insert({ ...o, mission_id: m, agent: "lead", content: "fixture" }));
    ok(await admin.from("agent_artifacts").insert({ ...o, mission_id: m, agent: "writer", kind: "email", title: "fixture", body: "fixture" }));
    ok(await admin.from("verifications").insert({ ...o, prospect_id: p, mission_id: m, source_kind: "outreach_message", source_id: crypto.randomUUID(), kind: "email", body_hash: "fixture", verdict: "pass" }));
    return { p, m };
  }
  const readIn = async (table: string, space: string) => ((await client.from(table).select("id").eq("space_id", space)).data ?? []).length;

  beforeAll(async () => {
    if (!s) return;
    const u = await admin.auth.admin.createUser({ email: `${tag}@example.invalid`, email_confirm: true, password: crypto.randomUUID() });
    if (u.error || !u.data.user) throw new Error("fixture user");
    other = u.data.user.id;
    ok(await admin.from("orgs").insert([{ id: org, name: `${tag} agency`, created_by: uid }, { id: foreign, name: `${tag} foreign`, created_by: other }]));
    ok(await admin.from("members").insert([
      { org_id: org, user_id: uid, email: "a1a@example.invalid", role: "member" },
      { org_id: org, user_id: other, email: `${tag}@example.invalid`, role: "member" },
      { org_id: foreign, user_id: other, email: `${tag}@example.invalid`, role: "owner" },
    ]));
    ok(await admin.from("spaces").insert([{ id: A, org_id: org, name: `${tag} Client A`, kind: "client" }, { id: B, org_id: org, name: `${tag} Client B`, kind: "client" }, { id: F, org_id: foreign, name: `${tag} F`, kind: "client" }]));
    ok(await admin.from("space_members").insert([{ org_id: org, space_id: A, user_id: uid }, { org_id: org, space_id: B, user_id: other }]));
    const seeded = await Promise.all([
      seed("A", uid, { org_id: org, space_id: A }), seed("B", other, { org_id: org, space_id: B }),
      seed("F", other, { org_id: foreign, space_id: F }), seed("OtherPersonal", other, { org_id: null, space_id: null }),
    ]);
    for (const [prefix, value] of ["a", "b", "f", "o"].map((p, i) => [p, seeded[i]!] as const)) {
      Object.assign(ids, Object.fromEntries(Object.entries(value).map(([k, v]) => [`${prefix}${k}`, v])));
    }
  }, 120_000);

  afterAll(async () => {
    if (!s) return;
    const all = [org, foreign];
    // Client rows block org/space deletion (ON DELETE RESTRICT): remove every fixture row first.
    const { data: ps } = await admin.from("prospects").select("id").like("business_name", `${tag}%`);
    const pids = (ps ?? []).map((p) => p.id as string);
    if (pids.length) await admin.from("verifications").delete().in("prospect_id", pids);
    for (const t of [...CORE].reverse()) await admin.from(t).delete().in("org_id", all);
    await admin.from("prospects").delete().like("business_name", `${tag}%`);
    await admin.from("agent_missions").delete().in("org_id", all);
    for (const t of ["offers", "proof_items"]) await admin.from(t).delete().in("org_id", all);
    await admin.from("offers").delete().eq("user_id", uid).like("title", `${tag}%`);
    await admin.from("proof_items").delete().eq("user_id", uid).like("title", `${tag}%`);
    await admin.from("business_facts").delete().in("org_id", all);
    await admin.from("business_facts").delete().eq("user_id", uid).like("label", `${tag}%`);
    await admin.from("space_activity").delete().in("org_id", all);
    await admin.from("space_members").delete().in("org_id", all);
    await admin.from("spaces").delete().in("org_id", all);
    await admin.from("members").delete().in("org_id", all);
    await admin.from("orgs").delete().in("id", all);
    await admin.from("rate_limits").delete().eq("subject", uid).in("action", ["write", "heavy_write"]);
    if (other) await admin.auth.admin.deleteUser(other);
  }, 120_000);

  it("CHECK: a row is personal or belongs to one client account of the same org, never half of each", async () => {
    const base = { user_id: uid, business_name: `${tag} check`, industry: "x" };
    expect((await admin.from("prospects").insert({ ...base, org_id: org })).error?.code).toBe("23514");
    expect((await admin.from("prospects").insert({ ...base, space_id: A })).error?.code).toBe("23514");
    expect((await admin.from("prospects").insert({ ...base, org_id: foreign, space_id: A })).error?.code).toBe("23503"); // space of another org
    const { data: def } = await admin.rpc("rover_scope_readable", { _org: org, _space: A }); // service role has no auth.uid()
    expect(def).toBe(false);
  });

  it("child-scope guard: children must match their prospect or mission; scope only changes via the move tool", async () => {
    const deny = (r: { error: { message: string } | null }, re: RegExp) => expect(r.error?.message ?? "").toMatch(re);
    deny(await admin.from("analyses").insert({ user_id: uid, prospect_id: ids["ap"], analysis_json: {} }), /match its prospect/);
    deny(await admin.from("prospect_notes").insert({ user_id: uid, org_id: org, space_id: B, prospect_id: ids["ap"], content: "x" }), /match its prospect/);
    deny(await admin.from("agent_tasks").insert({ user_id: uid, org_id: org, space_id: B, mission_id: ids["am"], agent: "x", instruction: "x" }), /match its mission/);
    deny(await admin.from("verifications").insert({ user_id: uid, prospect_id: ids["ap"], source_kind: "outreach_message", source_id: crypto.randomUUID(), kind: "email", body_hash: "x", verdict: "pass" }), /match its prospect/);
    deny(await admin.from("prospects").update({ space_id: B }).eq("id", ids["ap"]!), /move tool/);
    deny(await admin.from("deals").update({ org_id: null, space_id: null }).eq("prospect_id", ids["ap"]!), /move tool|match its prospect/);
  });

  it("role matrix on client rows: read / create / edit / delete / move", async () => {
    const { resolveScope } = await import("../rover-scope.server");
    const can = async (action: "read" | "create" | "edit" | "delete" | "move") => resolveScope(ctx(), sA, action).then(() => true, () => false);
    const expected: Record<string, boolean[]> = {
      owner: [true, true, true, true, true], admin: [true, true, true, true, true], manager: [true, true, true, true, true],
      member: [true, true, true, false, false], guest: [false, false, false, false, false],
    };
    for (const role of ROLES) {
      await setRole(role);
      const got = await Promise.all([can("read"), can("create"), can("edit"), can("delete"), can("move")]);
      expect({ role, got }).toEqual({ role, got: expected[role] });
      // Direct table reads follow the same rule; owners/admins see every client, others only their spaces.
      const seen = ((await client.from("prospects").select("id").in("id", [ids["ap"]!, ids["bp"]!])).data ?? []).map((r) => r.id).sort();
      const want = role === "owner" || role === "admin" ? [ids["ap"], ids["bp"]].sort() : role === "guest" ? [] : [ids["ap"]];
      expect({ role, seen }).toEqual({ role, seen: want });
      // No client-side writes on client rows for anyone.
      const upd = await client.from("prospects").update({ notes: "forged" }).eq("id", ids["ap"]!).select("id");
      expect(upd.data ?? []).toEqual([]);
      expect((await client.from("prospects").insert({ user_id: uid, org_id: org, space_id: A, business_name: "forged", industry: "x" })).error).not.toBeNull();
    }
    expect((await admin.from("prospects").select("notes").eq("id", ids["ap"]!).single()).data?.notes).toBeNull();
  });

  it("a member of client A reads none of client B, through tables and through the scope helper", async () => {
    await setRole("member");
    const { resolveScope, applyScope } = await import("../rover-scope.server");
    await Promise.all(CORE.map(async t => {
      const [b, a] = await Promise.all([readIn(t, B), readIn(t, A)]);
      expect({ t, b }).toEqual({ t, b: 0 });
      expect({ t, a: a > 0 }).toEqual({ t, a: true });
    }));
    await expect(resolveScope(ctx(), sB, "read")).rejects.toThrow(/access/);
    const r = await resolveScope(ctx(), sA, "read");
    await Promise.all(CORE.map(async t => {
      const rows = ((await applyScope(r.read.from(t).select("id,space_id"), r.scope, uid)).data ?? []) as { space_id: string }[];
      expect({ t, spaces: [...new Set(rows.map((x) => x.space_id))] }).toEqual({ t, spaces: [A] });
    }));
    // Forged scope pairs (B's space under A's org claim etc.) are refused as well.
    await expect(resolveScope(ctx(), { orgId: foreign, spaceId: B }, "read")).rejects.toThrow();
  });

  it("guests read nothing; other orgs and other people's personal rows stay invisible even to owners", async () => {
    await setRole("guest");
    await admin.from("space_members").upsert({ org_id: org, space_id: A, user_id: uid });
    await Promise.all(CORE.map(async t => {
      const [a, b] = await Promise.all([readIn(t, A), readIn(t, B)]);
      expect({ t, n: a + b }).toEqual({ t, n: 0 });
    }));
    await setRole("owner");
    const { resolveScope, applyScope } = await import("../rover-scope.server");
    await Promise.all(CORE.map(async t => expect({ t, f: await readIn(t, F) }).toEqual({ t, f: 0 })));
    await expect(resolveScope(ctx(), { orgId: foreign, spaceId: F }, "read")).rejects.toThrow();
    expect((await client.from("prospects").select("id").eq("id", ids["op"]!)).data).toEqual([]);
    expect((await client.from("prospect_notes").select("id").eq("prospect_id", ids["op"]!)).data).toEqual([]);
    // Personal scope never contains client rows, even ones the caller created.
    const personal = await resolveScope(ctx(), null, "read");
    const mine = ((await applyScope(personal.read.from("prospects").select("id"), personal.scope, uid)).data ?? []).map((x: { id: string }) => x.id);
    expect(mine).not.toContain(ids["ap"]);
    expect(mine).not.toContain(ids["op"]);
    await setRole("member");
  });

  it("knowledge context for a client-A record: org-wide + A only (no personal, no B) facts, offers and proof", async () => {
    await setRole("owner");
    const fact = (o: Record<string, unknown>) => ({ source_kind: "manual", section: "faq", status: "confirmed", ...o });
    ok(await admin.from("business_facts").insert([
      fact({ user_id: null, org_id: org, space_id: null, label: `${tag} wide`, value: `${tag} team refund 30 days` }),
      fact({ user_id: null, org_id: org, space_id: A, label: `${tag} factA`, value: `${tag} client A turnaround` }),
      fact({ user_id: null, org_id: org, space_id: B, label: `${tag} factB`, value: `${tag} client B secret` }),
      fact({ user_id: uid, label: `${tag} personal`, value: `${tag} my personal pricing` }),
    ] as never));
    const offer = (o: Record<string, unknown>) => ({ user_id: uid, status: "confirmed", is_current: true, fields: {}, ...o });
    ok(await admin.from("offers").insert([offer({ org_id: org, space_id: A, title: `${tag} offerA` }), offer({ org_id: org, space_id: B, title: `${tag} offerB` }), offer({ title: `${tag} offerPersonal` })]));
    ok(await admin.from("proof_items").insert([
      { user_id: uid, org_id: org, space_id: A, kind: "client", title: `${tag} proofA` },
      { user_id: uid, org_id: org, space_id: B, kind: "client", title: `${tag} proofB` },
      { user_id: uid, kind: "client", title: `${tag} proofPersonal` },
    ]));
    const { getKnowledgeContext } = await import("../knowledge-context.server");
    const k = await getKnowledgeContext({ db: client as never, scope: { kind: "client", ...sA }, userId: uid, workspaceId: null, task: "analysis", query: tag });
    const titles = k.items.map((i) => i.title).filter((t) => t?.startsWith(tag)).sort();
    expect(titles).toEqual([`${tag} factA`, `${tag} offerA`, `${tag} proofA`, `${tag} wide`].sort());
    expect(k.facts.map((f) => f.label)).not.toContain(`${tag} personal`);
    const { loadClaimContext } = await import("../claim-check.server");
    const claims = await loadClaimContext(client as never, uid, ids["ap"]!, null, { kind: "client", ...sA });
    const text = JSON.stringify(claims);
    expect(text).toContain(`${tag} client A turnaround`);
    expect(text).not.toMatch(new RegExp(`${tag} (client B secret|my personal pricing)`));
  });

  it("move tool: manager+ only, atomic, idempotent, children follow, reverse is owner/admin to the creator", async () => {
    await setRole("manager");
    await admin.from("rate_limits").delete().eq("subject", uid).in("action", ["write", "heavy_write"]);
    const one = await seed("Mine", uid, { org_id: null, space_id: null });
    const running = await seed("Running", uid, { org_id: null, space_id: null });
    ok(await admin.from("agent_missions").update({ status: "planning" }).eq("id", running.m));
    const move = (ids2: string[], space = A) => client.rpc("rover_move_to_client", { _ids: ids2, _org: org, _space: space });

    // Atomic: one blocked prospect fails the whole batch and nothing moves.
    expect((await move([one.p, running.p])).error?.message).toMatch(/mission/);
    expect((await admin.from("prospects").select("org_id").eq("id", one.p).single()).data?.org_id).toBeNull();
    // No access to B → refused; member role → refused; >500 → refused.
    expect((await move([one.p], B)).error).not.toBeNull();
    await setRole("member");
    expect((await move([one.p])).error?.message).toMatch(/manager/);
    await setRole("manager");
    expect((await move(Array.from({ length: 501 }, () => crypto.randomUUID()))).error?.message).toMatch(/500/);
    // Someone else's personal prospect is skipped, never moved.
    const first = await move([one.p, ids["op"]!]);
    ok(first);
    expect(first.data).toEqual({ moved: 1, already: 0, skipped: 1 });
    for (const t of CORE) {
      const col = ["agent_tasks", "agent_messages", "agent_artifacts"].includes(t) ? "mission_id" : t === "prospects" ? "id" : "prospect_id";
      const rows = ((await admin.from(t).select("org_id,space_id,user_id").eq(col, col === "mission_id" ? one.m : one.p)).data ?? []) as { org_id: string; space_id: string; user_id: string }[];
      expect({ t, n: rows.length > 0, scoped: rows.every((r) => r.org_id === org && r.space_id === A && r.user_id === uid) }).toEqual({ t, n: true, scoped: true });
    }
    expect((await admin.from("prospects").select("org_id").eq("id", ids["op"]!).single()).data?.org_id).toBeNull();
    const activity = (await admin.from("prospect_activities").select("detail").eq("prospect_id", one.p).eq("kind", "scope_moved")).data ?? [];
    expect(activity.map((a) => a.detail)).toEqual(["Moved from personal to a client account"]);
    // Idempotent.
    expect((await move([one.p])).data).toEqual({ moved: 0, already: 1, skipped: 0 });

    // Reverse: managers can't; owners/admins can, and everything returns to the creator's personal scope.
    expect((await client.rpc("rover_move_to_personal", { _ids: [one.p] })).error?.message).toMatch(/owners and admins/);
    await setRole("admin");
    ok(await admin.from("prospect_notes").insert({ user_id: other, org_id: org, space_id: A, prospect_id: one.p, content: "colleague note" }));
    const back = await client.rpc("rover_move_to_personal", { _ids: [one.p] });
    ok(back);
    expect(back.data).toEqual({ moved: 1, already: 0, skipped: 0 });
    for (const t of CORE) {
      const col = ["agent_tasks", "agent_messages", "agent_artifacts"].includes(t) ? "mission_id" : t === "prospects" ? "id" : "prospect_id";
      const rows = ((await admin.from(t).select("org_id,space_id,user_id").eq(col, col === "mission_id" ? one.m : one.p)).data ?? []) as { org_id: string | null; user_id: string }[];
      expect({ t, personal: rows.every((r) => r.org_id === null && r.user_id === uid) }).toEqual({ t, personal: true });
    }
    expect((await client.rpc("rover_move_to_personal", { _ids: [one.p] })).data).toEqual({ moved: 0, already: 1, skipped: 0 });
    await setRole("member");
  });

  it("house account: created once per org, staff only", async () => {
    await setRole("guest");
    expect((await client.rpc("rover_house_space", { _org: org })).error).not.toBeNull();
    await setRole("member");
    const h1 = await client.rpc("rover_house_space", { _org: org });
    const h2 = await client.rpc("rover_house_space", { _org: org });
    ok(h1);
    expect(h2.data).toBe(h1.data);
    const row = (await admin.from("spaces").select("name,kind,is_house").eq("id", h1.data as string).single()).data;
    expect(row).toEqual({ name: "Our agency", kind: "team", is_house: true });
    expect((await client.rpc("rover_scope_readable", { _org: org, _space: h1.data as string })).data).toBe(true);
  });
});
