import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { cleanupWorkFixtureOrgs } from "./work-test-cleanup";

const sessionPath = `${homedir()}/.cache/lovable-auth/session.json`;
const session = process.env["LOVABLE_BROWSER_SUPABASE_SESSION_JSON"] || (existsSync(sessionPath) ? JSON.stringify(JSON.parse(readFileSync(sessionPath, "utf8")).session) : undefined);

describe.skipIf(!session)("Prospects P1 real assignment (fixtures only)", () => {
  const s = session ? JSON.parse(session) as { access_token: string; user: { id: string } } : null;
  const client = createClient<Database>(process.env["SUPABASE_URL"]!, process.env["SUPABASE_PUBLISHABLE_KEY"]!, { auth: { persistSession: false }, global: { headers: { Authorization: `Bearer ${s?.access_token}` } } }) as SupabaseClient<any>;
  const admin = createClient<Database>(process.env["SUPABASE_URL"]!, process.env["SUPABASE_SERVICE_ROLE_KEY"]!, { auth: { persistSession: false } }) as SupabaseClient<any>;
  const uid = s?.user.id ?? "", tag = `p1assignfixture${Date.now().toString(36)}`;
  const org = crypto.randomUUID(), space = crypto.randomUUID();
  let one = "", two = "";
  const ids = [crypto.randomUUID(), crypto.randomUUID(), crypto.randomUUID(), crypto.randomUUID()].sort();
  const personal = crypto.randomUUID();
  const ok = (result: { error: unknown }) => expect(result.error).toBeNull();

  beforeAll(async () => {
    if (!s) return;
    for (const [index, set] of [[1, (v: string) => { one = v; }], [2, (v: string) => { two = v; }]] as const) {
      const user = await admin.auth.admin.createUser({ email: `${tag}-${index}@example.invalid`, email_confirm: true, password: crypto.randomUUID() });
      if (user.error || !user.data.user) throw new Error("fixture user"); set(user.data.user.id);
    }
    ok(await admin.from("orgs").insert({ id: org, name: `${tag} agency`, created_by: uid }));
    ok(await admin.from("members").insert([
      { org_id: org, user_id: uid, email: "assign-owner@example.invalid", role: "owner" },
      { org_id: org, user_id: one, email: "assign-one@example.invalid", role: "member" },
      { org_id: org, user_id: two, email: "assign-two@example.invalid", role: "member" },
    ]));
    ok(await admin.from("spaces").insert({ id: space, org_id: org, name: `${tag} client`, kind: "client" }));
    ok(await admin.from("space_members").insert([{ org_id: org, space_id: space, user_id: one }, { org_id: org, space_id: space, user_id: two }]));
    ok(await admin.from("prospects").insert(ids.map((id, index) => ({ id, user_id: uid, org_id: org, space_id: space, business_name: `${tag} ${index}`, industry: "Dental", starred: false }))));
    ok(await admin.from("prospects").insert({ id: personal, user_id: uid, business_name: `${tag} personal`, industry: "Dental" }));
  }, 120_000);

  afterAll(async () => {
    if (!s) return;
    await admin.from("prospects").delete().eq("id", personal);
    await cleanupWorkFixtureOrgs(admin, [org]);
    if (one) await admin.auth.admin.deleteUser(one);
    if (two) await admin.auth.admin.deleteUser(two);
  }, 120_000);

  it("round-robins atomically across only staff with client access", async () => {
    const result = await client.rpc("prospect_assign_command", { _ids: ids, _org: org, _space: space, _assignees: [one, two] });
    ok(result);
    expect((result.data as any).assigned).toBe(4);
    const rows = (await admin.from("prospects").select("id,assignee_id").in("id", ids).order("id")).data ?? [];
    expect(rows.map((row) => row.assignee_id)).toEqual([one, two, one, two]);
  });

  it("creates body-free notices and re-checks that recipients can read the prospect", async () => {
    const notices = (await admin.from("notifications").select("user_id,kind,subject_type,subject_id,actor_id").eq("org_id", org).eq("kind", "prospect_assigned")).data ?? [];
    expect(notices).toHaveLength(4);
    expect(notices.every((notice) => notice.subject_type === "prospect" && notice.actor_id === uid)).toBe(true);
    expect(Object.keys(notices[0] ?? {}).sort()).toEqual(["actor_id", "kind", "subject_id", "subject_type", "user_id"]);
    expect((await admin.rpc("inbox_user_can_read", { _user: one, _type: "prospect", _id: ids[0] })).data).toBe(true);
  });

  it("rejects cross-scope, personal-other-user and revoked-staff assignment", async () => {
    expect((await client.rpc("prospect_assign_command", { _ids: [...ids, personal], _org: org, _space: space, _assignees: [one] })).error).not.toBeNull();
    expect((await client.rpc("prospect_assign_command", { _ids: [personal], _org: null, _space: null, _assignees: [one] })).error).not.toBeNull();
    ok(await client.rpc("prospect_assign_command", { _ids: [personal], _org: null, _space: null, _assignees: [uid] }));
    expect((await admin.from("prospects").select("assignee_id").eq("id", personal).single()).data?.assignee_id).toBe(uid);
    ok(await admin.from("space_members").delete().eq("org_id", org).eq("space_id", space).eq("user_id", one));
    expect((await client.rpc("prospect_assign_command", { _ids: [ids[0]], _org: org, _space: space, _assignees: [one] })).error).not.toBeNull();
    ok(await admin.from("space_members").insert({ org_id: org, space_id: space, user_id: one }));
  });

  it("enforces personal ownership in the trigger even for a privileged direct update", async () => {
    expect((await admin.from("prospects").update({ assignee_id: one }).eq("id", personal)).error).not.toBeNull();
    expect((await admin.from("prospects").select("assignee_id").eq("id", personal).single()).data?.assignee_id).toBe(uid);
  });
});
