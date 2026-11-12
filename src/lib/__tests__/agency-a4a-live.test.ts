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
  const uid = s?.user.id ?? "", tag = `a4a${Date.now().toString(36)}`, org = crypto.randomUUID(), A = crypto.randomUUID(), B = crypto.randomUUID();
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
    await admin.from("rate_limits").delete().eq("subject", uid).in("action", ["write", "heavy_write"]);
    await admin.from("orgs").delete().eq("id", org);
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
});
