import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { cleanupWorkFixtureOrgs } from "./work-test-cleanup";

const sessionPath = `${homedir()}/.cache/lovable-auth/session.json`;
const session = process.env["LOVABLE_BROWSER_SUPABASE_SESSION_JSON"] || (existsSync(sessionPath) ? JSON.stringify(JSON.parse(readFileSync(sessionPath, "utf8")).session) : undefined);

describe.skipIf(!session)("Prospects P1 tags and custom fields (fixtures only)", () => {
  const s = session ? JSON.parse(session) as { access_token: string; user: { id: string } } : null;
  const client = createClient<Database>(process.env["SUPABASE_URL"]!, process.env["SUPABASE_PUBLISHABLE_KEY"]!, { auth: { persistSession: false }, global: { headers: { Authorization: `Bearer ${s?.access_token}` } } }) as SupabaseClient<any>;
  const admin = createClient<Database>(process.env["SUPABASE_URL"]!, process.env["SUPABASE_SERVICE_ROLE_KEY"]!, { auth: { persistSession: false } }) as SupabaseClient<any>;
  const uid = s?.user.id ?? "", tag = `p1fieldsfixture${Date.now().toString(36)}`;
  const org = crypto.randomUUID(), otherOrg = crypto.randomUUID(), A = crypto.randomUUID(), B = crypto.randomUUID(), field = crypto.randomUUID();
  const ok = (result: { error: unknown }) => expect(result.error).toBeNull();

  beforeAll(async () => {
    if (!s) return;
    ok(await admin.from("orgs").insert([{ id: org, name: `${tag} agency`, created_by: uid }, { id: otherOrg, name: `${tag} other`, created_by: uid }]));
    ok(await admin.from("members").insert([{ org_id: org, user_id: uid, email: "fields-owner@example.invalid", role: "owner" }, { org_id: otherOrg, user_id: uid, email: "fields-other@example.invalid", role: "owner" }]));
    ok(await admin.from("spaces").insert([{ id: A, org_id: org, name: `${tag} A`, kind: "client" }, { id: B, org_id: otherOrg, name: `${tag} B`, kind: "client" }]));
    ok(await admin.from("space_members").insert([{ org_id: org, space_id: A, user_id: uid }, { org_id: otherOrg, space_id: B, user_id: uid }]));
    ok(await admin.from("prospect_tags").insert([{ user_id: uid, org_id: org, space_id: A, name: "Hot" }, { user_id: uid, org_id: otherOrg, space_id: B, name: "Foreign" }]));
    ok(await admin.from("prospect_custom_field_definitions").insert({ id: field, user_id: uid, org_id: org, space_id: A, name: "Employees", field_type: "number", options: [] }));
    ok(await admin.from("prospects").insert([{ user_id: uid, org_id: org, space_id: A, business_name: `${tag} match`, industry: "Dental", tags: ["Hot"], custom_fields: { [field]: 42 } }, { user_id: uid, org_id: org, space_id: A, business_name: `${tag} other`, industry: "Dental", tags: [], custom_fields: {} }, { user_id: uid, org_id: otherOrg, space_id: B, business_name: `${tag} foreign`, industry: "Dental", tags: ["Hot"], custom_fields: { [field]: 42 } }]));
  }, 120_000);
  afterAll(async () => { if (s) await cleanupWorkFixtureOrgs(admin, [org, otherOrg]); }, 120_000);

  const base = { _org: org, _space: A, _q: null, _stage: null, _priority: null, _industry: null, _starred: null, _min_score: null, _max_score: null, _has_contact: null, _activity_before: null, _activity_after: null, _sort: "newest", _cursor_value: null, _cursor_id: null, _limit: 50, _assignee: null, _not_contacted: false, _no_reply_before: null, _tags: null, _custom: null };

  it("reads only account tag lists and never permits direct writes", async () => {
    expect(((await client.from("prospect_tags").select("name").eq("space_id", A)).data ?? []).map((row) => row.name)).toEqual(["Hot"]);
    expect((await client.from("prospect_custom_field_definitions").select("id").eq("space_id", B)).data ?? []).toEqual([]);
    expect((await client.from("prospect_tags").insert({ user_id: uid, org_id: org, space_id: A, name: "Forged" })).error).not.toBeNull();
    expect((await client.from("prospect_custom_field_definitions").insert({ user_id: uid, org_id: org, space_id: A, name: "Forged", field_type: "text" })).error).not.toBeNull();
  });
  it("filters by all required tags and typed custom-field JSON inside the exact scope", async () => {
    expect(Number(((await client.rpc("prospect_list_page_v3", { ...base, _tags: ["Hot"] })).data as any).total)).toBe(1);
    expect(Number(((await client.rpc("prospect_list_page_v3", { ...base, _custom: { [field]: 42 } })).data as any).total)).toBe(1);
    expect(Number(((await client.rpc("prospect_list_page_v3", { ...base, _org: otherOrg, _space: B, _tags: ["Hot"] })).data as any).total)).toBe(1);
    expect((await client.rpc("prospect_list_page_v3", { ...base, _org: otherOrg, _space: A })).error).not.toBeNull();
  });
});
