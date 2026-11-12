import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";

// Agency A1b live checks on FIXTURE orgs only (never the user's real prospects, drafts or credits): the tightened
// child policies, the org rulebook, background work keeping its account, client counts in the brief and the
// explicit copy-from-Personal. Fixtures carry a per-run tag and are removed in afterAll.
const sessionPath = `${homedir()}/.cache/lovable-auth/session.json`;
const session = process.env["LOVABLE_BROWSER_SUPABASE_SESSION_JSON"] || (existsSync(sessionPath) ? JSON.stringify(JSON.parse(readFileSync(sessionPath, "utf8")).session) : undefined);
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Db = SupabaseClient<any>;

describe.skipIf(!session)("agency A1b: policies, rulebook, crons, brief counts, copies (fixtures only)", () => {
  const s = session ? (JSON.parse(session) as { access_token: string; user: { id: string } }) : null;
  const url = process.env["SUPABASE_URL"]!, key = process.env["SUPABASE_PUBLISHABLE_KEY"]!, adminKey = process.env["SUPABASE_SERVICE_ROLE_KEY"]!;
  const client = createClient<Database>(url, key, { auth: { persistSession: false }, global: { headers: { Authorization: `Bearer ${s?.access_token}` } } }) as unknown as Db;
  const admin = createClient<Database>(url, adminKey, { auth: { persistSession: false } }) as unknown as Db;
  const uid = s?.user.id ?? "";
  const tag = `a1bfixture${Date.now().toString(36)}`;
  const org = crypto.randomUUID(), foreign = crypto.randomUUID();
  const A = crypto.randomUUID(), B = crypto.randomUUID(), F = crypto.randomUUID();
  const v: Record<string, string> = {};
  let other = "";
  const ok = (r: { error: unknown }) => expect(r.error).toBeNull();
  const setRole = async (role: string) => ok(await admin.from("members").update({ role }).eq("org_id", org).eq("user_id", uid));
  const today = new Date().toISOString().slice(0, 10);

  async function verification(name: string, owner: string, scope: { org_id: string | null; space_id: string | null }, due = false) {
    const p = crypto.randomUUID(), ver = crypto.randomUUID();
    ok(await admin.from("prospects").insert({ id: p, user_id: owner, ...scope, business_name: `${tag} ${name}`, industry: "Dental", ...(due ? { next_action_due: `${today}T00:00:00Z`, next_action: "Call" } : {}) }));
    ok(await admin.from("verifications").insert({ id: ver, user_id: owner, ...scope, prospect_id: p, source_kind: "outreach_message", source_id: crypto.randomUUID(), kind: "email", body_hash: `${tag}-${name}`, verdict: "pass" }));
    ok(await admin.from("verification_findings").insert({ verification_id: ver, user_id: owner, rule: "fixture", severity: "warning", origin: "rule", reason: `${tag} ${name}` }));
    return { p, ver };
  }

  beforeAll(async () => {
    if (!s) return;
    const u = await admin.auth.admin.createUser({ email: `${tag}@example.invalid`, email_confirm: true, password: crypto.randomUUID() });
    if (u.error || !u.data.user) throw new Error("fixture user");
    other = u.data.user.id;
    ok(await admin.from("orgs").insert([{ id: org, name: `${tag} agency`, created_by: uid }, { id: foreign, name: `${tag} foreign`, created_by: other }]));
    ok(await admin.from("members").insert([
      { org_id: org, user_id: uid, email: "a1b@example.invalid", role: "member" },
      { org_id: org, user_id: other, email: `${tag}@example.invalid`, role: "member" },
      { org_id: foreign, user_id: other, email: `${tag}@example.invalid`, role: "owner" },
    ]));
    ok(await admin.from("spaces").insert([{ id: A, org_id: org, name: `${tag} Client A`, kind: "client" }, { id: B, org_id: org, name: `${tag} Client B`, kind: "client" }, { id: F, org_id: foreign, name: `${tag} F`, kind: "client" }]));
    ok(await admin.from("space_members").insert([{ org_id: org, space_id: A, user_id: uid }, { org_id: org, space_id: B, user_id: other }]));
    // A is created by someone else on purpose: client reads must not depend on who created the parent.
    const a = await verification("A", other, { org_id: org, space_id: A }, true);
    const b = await verification("B", other, { org_id: org, space_id: B }, true);
    const f = await verification("F", other, { org_id: foreign, space_id: F });
    const o = await verification("OtherPersonal", other, { org_id: null, space_id: null });
    const m = await verification("MinePersonal", uid, { org_id: null, space_id: null });
    Object.assign(v, { a: a.ver, b: b.ver, f: f.ver, o: o.ver, m: m.ver, ap: a.p });
    const mission = crypto.randomUUID();
    ok(await admin.from("agent_missions").insert({ id: mission, user_id: uid, org_id: org, space_id: A, prospect_id: a.p, goal: "fixture", status: "completed" }));
    ok(await admin.from("agent_artifacts").insert({ mission_id: mission, user_id: uid, org_id: org, space_id: A, agent: "writer", kind: "email", title: `${tag} pending`, body: "fixture", status: "pending" }));
    ok(await admin.from("verifier_org_rules").insert([{ org_id: org, kind: "banned_phrase", config: { phrase: tag }, created_by: uid }, { org_id: foreign, kind: "banned_phrase", config: { phrase: tag }, created_by: other }]));
  }, 120_000);

  afterAll(async () => {
    if (!s) return;
    const all = [org, foreign];
    const { data: vs } = await admin.from("verifications").select("id").like("body_hash", `${tag}%`);
    const vids = (vs ?? []).map((x) => x.id as string);
    if (vids.length) await admin.from("verification_findings").delete().in("verification_id", vids);
    await admin.from("verifications").delete().like("body_hash", `${tag}%`);
    await admin.from("agent_artifacts").delete().in("org_id", all);
    await admin.from("agent_missions").delete().in("org_id", all);
    await admin.from("prospects").delete().like("business_name", `${tag}%`);
    await admin.from("offers").delete().in("org_id", all);
    await admin.from("offers").delete().eq("user_id", uid).like("title", `${tag}%`);
    await admin.from("verifier_org_rules").delete().in("org_id", all);
    await admin.from("space_members").delete().in("org_id", all);
    await admin.from("spaces").delete().in("org_id", all);
    await admin.from("members").delete().in("org_id", all);
    await admin.from("orgs").delete().in("id", all);
    await admin.from("rate_limits").delete().eq("subject", uid).in("action", ["write", "heavy_write"]);
    if (other) await admin.auth.admin.deleteUser(other);
  }, 120_000);

  const findings = async (ver: string) => ((await client.from("verification_findings").select("id").eq("verification_id", ver)).data ?? []).length;

  it("policy fix: findings follow their verification's account, never the finding's own user_id", async () => {
    await setRole("member");
    expect(await findings(v["a"]!)).toBe(1); // client A, created by someone else
    expect(await findings(v["b"]!)).toBe(0); // client B: not assigned
    expect(await findings(v["f"]!)).toBe(0); // another org
    expect(await findings(v["o"]!)).toBe(0); // someone else's personal
    expect(await findings(v["m"]!)).toBe(1); // my own personal
    // A finding row stamped with my user_id under someone else's verification stays invisible.
    ok(await admin.from("verification_findings").insert({ verification_id: v["o"]!, user_id: uid, rule: "forged", severity: "info", origin: "rule", reason: tag }));
    expect(await findings(v["o"]!)).toBe(0);
    await setRole("guest");
    expect(await findings(v["a"]!)).toBe(0);
    await setRole("member");
  });

  it("org rulebook: staff read their org's rules only, guests none, nobody writes directly", async () => {
    const read = async () => ((await client.from("verifier_org_rules").select("org_id").in("org_id", [org, foreign])).data ?? []).map((r: { org_id: string }) => r.org_id);
    expect(await read()).toEqual([org]);
    expect((await client.from("verifier_org_rules").insert({ org_id: org, kind: "banned_phrase", config: {} })).error).not.toBeNull();
    await setRole("guest");
    expect(await read()).toEqual([]);
    await setRole("member");
  });

  it("background work keeps its account: re-checks the creator before acting in a client", async () => {
    const { creatorStillOnClient } = await import("../rover-scope.server");
    expect(await creatorStillOnClient({ kind: "personal" }, uid)).toBe(true);
    expect(await creatorStillOnClient({ kind: "client", orgId: org, spaceId: A }, uid)).toBe(true);
    expect(await creatorStillOnClient({ kind: "client", orgId: org, spaceId: B }, uid)).toBe(false);
    expect(await creatorStillOnClient({ kind: "client", orgId: foreign, spaceId: F }, uid)).toBe(false);
    await setRole("guest");
    expect(await creatorStillOnClient({ kind: "client", orgId: org, spaceId: A }, uid)).toBe(false);
    await setRole("member");
    ok(await admin.from("spaces").update({ archived_at: new Date().toISOString() }).eq("id", A));
    expect(await creatorStillOnClient({ kind: "client", orgId: org, spaceId: A }, uid)).toBe(false);
    ok(await admin.from("spaces").update({ archived_at: null }).eq("id", A));
  });

  it("personal brief: 'Clients needing you' shows counts for clients I can open, never details or other clients", async () => {
    const { buildBriefData } = await import("../workspace-brief.server");
    const { formatBrief } = await import("../connect");
    await setRole("member");
    const data = await buildBriefData(admin as never, uid, org, today, async () => []);
    expect(data.clients).toEqual([{ name: `${tag} Client A`, followUps: 1, approvals: 1 }]);
    const body = formatBrief(data);
    expect(body).toContain("Clients needing you");
    expect(body).not.toContain(`${tag} A`); // the prospect name never appears
    expect(body).not.toContain("Client B");
    await setRole("admin"); // owners/admins see every client in the org, still counts only
    const all = await buildBriefData(admin as never, uid, org, today, async () => []);
    expect(all.clients?.map((c) => c.name).sort()).toEqual([`${tag} Client A`, `${tag} Client B`]);
    expect(all.clients?.find((c) => c.name.endsWith("Client B"))).toEqual({ name: `${tag} Client B`, followUps: 1, approvals: 0 });
    await setRole("member");
  });

  it("copy from Personal: explicit, idempotent, lands only in the chosen client", async () => {
    ok(await admin.from("offers").insert({ user_id: uid, title: `${tag} offer`, status: "confirmed" }));
    const { resolveScope } = await import("../rover-scope.server");
    const { copyToClient } = await import("../agency-copy.server");
    const r = await resolveScope({ supabase: client, userId: uid }, { orgId: org, spaceId: A }, "create");
    const want = { offers: true, proof: false, knowledge: false };
    const first = await copyToClient(r, want);
    expect(first.offers).toBeGreaterThanOrEqual(1);
    expect((await copyToClient(r, want)).offers).toBe(0);
    const inA = (await client.from("offers").select("title").eq("space_id", A).eq("title", `${tag} offer`)).data ?? [];
    const inB = (await admin.from("offers").select("id").eq("space_id", B)).data ?? [];
    expect(inA.length).toBe(1);
    expect(inB.length).toBe(0);
    await expect(resolveScope({ supabase: client, userId: uid }, { orgId: org, spaceId: B }, "create")).rejects.toThrow();
  });
});
