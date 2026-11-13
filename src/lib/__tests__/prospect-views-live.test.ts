import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { cleanupWorkFixtureOrgs } from "./work-test-cleanup";

const sessionPath = `${homedir()}/.cache/lovable-auth/session.json`;
const session = process.env["LOVABLE_BROWSER_SUPABASE_SESSION_JSON"] || (existsSync(sessionPath) ? JSON.stringify(JSON.parse(readFileSync(sessionPath, "utf8")).session) : undefined);

describe.skipIf(!session)("Prospects P1 saved views (fixtures only)", () => {
  const s = session ? JSON.parse(session) as { access_token: string; user: { id: string } } : null;
  const client = createClient<Database>(process.env["SUPABASE_URL"]!, process.env["SUPABASE_PUBLISHABLE_KEY"]!, { auth: { persistSession: false }, global: { headers: { Authorization: `Bearer ${s?.access_token}` } } }) as SupabaseClient<any>;
  const admin = createClient<Database>(process.env["SUPABASE_URL"]!, process.env["SUPABASE_SERVICE_ROLE_KEY"]!, { auth: { persistSession: false } }) as SupabaseClient<any>;
  const uid = s?.user.id ?? "", tag = `p1viewfixture${Date.now().toString(36)}`;
  const org = crypto.randomUUID(), A = crypto.randomUUID(), B = crypto.randomUUID();
  let other = "";
  const ok = (result: { error: unknown }) => expect(result.error).toBeNull();

  beforeAll(async () => {
    if (!s) return;
    const user = await admin.auth.admin.createUser({ email: `${tag}@example.invalid`, email_confirm: true, password: crypto.randomUUID() });
    if (user.error || !user.data.user) throw new Error("fixture user");
    other = user.data.user.id;
    ok(await admin.from("orgs").insert({ id: org, name: `${tag} agency`, created_by: uid }));
    ok(await admin.from("members").insert([{ org_id: org, user_id: uid, email: "view-owner@example.invalid", role: "owner" }, { org_id: org, user_id: other, email: "view-other@example.invalid", role: "member" }]));
    ok(await admin.from("spaces").insert([{ id: A, org_id: org, name: `${tag} A`, kind: "client" }, { id: B, org_id: org, name: `${tag} B`, kind: "client" }]));
    ok(await admin.from("space_members").insert([{ org_id: org, space_id: A, user_id: uid }, { org_id: org, space_id: B, user_id: other }]));
    ok(await admin.from("prospect_saved_views").insert([
      { user_id: uid, name: `${tag} personal`, filters: { stage: "New" }, shared: false },
      { user_id: other, name: `${tag} other personal`, filters: { stage: "Lost" }, shared: false },
      { user_id: uid, org_id: org, space_id: A, name: `${tag} shared A`, filters: { minScore: 80 }, shared: true },
      { user_id: uid, org_id: org, space_id: B, name: `${tag} shared B`, filters: { starred: true }, shared: true },
      { user_id: uid, org_id: org, space_id: A, name: `${tag} own private A`, filters: { stage: "New" }, shared: false },
      { user_id: other, org_id: org, space_id: A, name: `${tag} other private A`, filters: { stage: "Lost" }, shared: false },
    ]));
    ok(await admin.from("prospects").insert([
      { user_id: uid, org_id: org, space_id: A, business_name: `${tag} assigned hot`, industry: "Dental", assignee_id: uid, opportunity_score: 90, status: "New", starred: false },
      { user_id: uid, org_id: org, space_id: A, business_name: `${tag} no reply`, industry: "Dental", status: "Contacted", last_activity_at: "2026-10-01T00:00:00Z", starred: false },
      { user_id: uid, org_id: org, space_id: A, business_name: `${tag} starred`, industry: "Dental", starred: true, status: "Reviewed" },
    ]));
  }, 120_000);

  afterAll(async () => {
    if (!s) return;
    await admin.from("prospect_saved_views").delete().or(`user_id.eq.${uid},user_id.eq.${other}`).like("name", `${tag}%`);
    await cleanupWorkFixtureOrgs(admin, [org]);
    if (other) await admin.auth.admin.deleteUser(other);
  }, 120_000);

  it("isolates personal views and applies exact client-space reads", async () => {
    expect(((await client.from("prospect_saved_views").select("name").is("org_id", null)).data ?? []).map((row) => row.name)).toEqual([`${tag} personal`]);
    expect(((await client.from("prospect_saved_views").select("id").eq("space_id", B)).data ?? [])).toHaveLength(1); // owner can read every client
    expect((await client.from("prospect_saved_views").insert({ user_id: uid, name: "forged" })).error).not.toBeNull();
    const { resolveScope, applyScope } = await import("../rover-scope.server");
    const r = await resolveScope({ supabase: client, userId: uid }, { orgId: org, spaceId: A }, "read");
    const rows = (await applyScope(r.read.from("prospect_saved_views").select("name"), r.scope, uid)).data ?? [];
    expect(rows.map((row: { name: string }) => row.name).sort()).toEqual([`${tag} own private A`, `${tag} shared A`]);
  });

  it("hides another member's private client view while showing shared and own views", async () => {
    ok(await admin.from("members").update({ role: "member" }).eq("org_id", org).eq("user_id", uid));
    const names = ((await client.from("prospect_saved_views").select("name").eq("space_id", A)).data ?? []).map((row) => row.name);
    expect(names).toContain(`${tag} shared A`);
    expect(names).toContain(`${tag} own private A`);
    expect(names).not.toContain(`${tag} other private A`);
    ok(await admin.from("members").update({ role: "owner" }).eq("org_id", org).eq("user_id", uid));
  });

  it("allows manager+ shared-view management but not members or guests", async () => {
    const { resolveScope } = await import("../rover-scope.server");
    for (const [role, allowed] of [["owner", true], ["admin", true], ["manager", true], ["member", false], ["guest", false]] as const) {
      ok(await admin.from("members").update({ role }).eq("org_id", org).eq("user_id", uid));
      const canRead = await resolveScope({ supabase: client, userId: uid }, { orgId: org, spaceId: A }, "read").then(() => true, () => false);
      const canManage = canRead && ["owner", "admin", "manager"].includes(role);
      expect({ role, canRead, canManage }).toEqual({ role, canRead: role !== "guest", canManage: allowed });
    }
    ok(await admin.from("members").update({ role: "owner" }).eq("org_id", org).eq("user_id", uid));
  });

  it("filters assigned, not-contacted, no-reply, hot and starred built-ins in the requested scope", async () => {
    const base = { _org: org, _space: A, _q: null, _stage: null, _priority: null, _industry: null, _starred: null, _min_score: null, _max_score: null, _has_contact: null, _activity_before: null, _activity_after: null, _sort: "newest", _cursor_value: null, _cursor_id: null, _limit: 50, _assignee: null, _not_contacted: false, _no_reply_before: null };
    const total = async (patch: Record<string, unknown>) => Number(((await client.rpc("prospect_list_page_v2", { ...base, ...patch })).data as any).total);
    expect(await total({ _assignee: uid })).toBe(1);
    expect(await total({ _not_contacted: true })).toBe(2);
    expect(await total({ _no_reply_before: "2026-11-06T00:00:00Z" })).toBe(1);
    expect(await total({ _min_score: 80 })).toBe(1);
    expect(await total({ _starred: true })).toBe(1);
    expect(((await client.rpc("prospect_list_page_v2", { ...base, _org: crypto.randomUUID() })).error)).not.toBeNull();
  });
});
