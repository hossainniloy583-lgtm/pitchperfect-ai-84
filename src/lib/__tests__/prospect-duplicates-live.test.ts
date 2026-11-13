import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { cleanupWorkFixtureOrgs } from "./work-test-cleanup";

const sessionPath = `${homedir()}/.cache/lovable-auth/session.json`;
const session = process.env["LOVABLE_BROWSER_SUPABASE_SESSION_JSON"] || (existsSync(sessionPath) ? JSON.stringify(JSON.parse(readFileSync(sessionPath, "utf8")).session) : undefined);

describe.skipIf(!session)("Prospects P1 duplicates and atomic merge (fixtures only)", () => {
  const s = session ? JSON.parse(session) as { access_token: string; user: { id: string } } : null;
  const client = createClient<Database>(process.env["SUPABASE_URL"]!, process.env["SUPABASE_PUBLISHABLE_KEY"]!, { auth: { persistSession: false }, global: { headers: { Authorization: `Bearer ${s?.access_token}` } } }) as SupabaseClient<any>;
  const admin = createClient<Database>(process.env["SUPABASE_URL"]!, process.env["SUPABASE_SERVICE_ROLE_KEY"]!, { auth: { persistSession: false } }) as SupabaseClient<any>;
  const uid = s?.user.id ?? "", tag = `p1mergefixture${Date.now().toString(36)}`;
  const org = crypto.randomUUID(), A = crypto.randomUUID(), B = crypto.randomUUID(), keep = crypto.randomUUID(), drop = crypto.randomUUID(), foreign = crypto.randomUUID();
  const emptyKeep = crypto.randomUUID(), emptyDrop = crypto.randomUUID();
  const mission = crypto.randomUUID(), routine = crypto.randomUUID(), scope = { org_id: org, space_id: A };
  const ok = (result: { error: unknown }) => expect(result.error).toBeNull();

  beforeAll(async () => {
    if (!s) return;
    ok(await admin.from("orgs").insert({ id: org, name: `${tag} agency`, created_by: uid }));
    ok(await admin.from("members").insert({ org_id: org, user_id: uid, email: "merge-owner@example.invalid", role: "owner" }));
    ok(await admin.from("spaces").insert([{ id: A, org_id: org, name: `${tag} A`, kind: "client" }, { id: B, org_id: org, name: `${tag} B`, kind: "client" }]));
    ok(await admin.from("space_members").insert([{ org_id: org, space_id: A, user_id: uid }, { org_id: org, space_id: B, user_id: uid }]));
    ok(await admin.from("prospects").insert([
      { id: keep, user_id: uid, ...scope, business_name: `${tag} Cafe`, industry: "Restaurant", website: "https://Example.com/path", city: "Dhaka", tags: [], custom_fields: {} },
      { id: drop, user_id: uid, ...scope, business_name: `${tag} Cafe duplicate`, industry: "Restaurant", website: "example.com/other", city: "Dhaka", tags: ["Merged"], custom_fields: {} },
      { id: foreign, user_id: uid, org_id: org, space_id: B, business_name: `${tag} Cafe`, industry: "Restaurant", website: "example.com", city: "Dhaka", tags: [], custom_fields: {} },
      { id: emptyKeep, user_id: uid, ...scope, business_name: `${tag} Empty Keep`, industry: "Restaurant", website: "empty-keep.example", tags: [], custom_fields: {} },
      { id: emptyDrop, user_id: uid, ...scope, business_name: `${tag} Empty Drop`, industry: "Restaurant", website: "empty-drop.example", tags: [], custom_fields: {} },
    ]));
    const base = { user_id: uid, ...scope, prospect_id: drop };
    ok(await admin.from("prospect_notes").insert({ ...base, content: "merge note" }));
    ok(await admin.from("prospect_activities").insert({ ...base, kind: "stage", detail: "merge activity" }));
    ok(await admin.from("contacts").insert({ ...base, full_name: "Fixture Contact", source: "manual", verification: "unverified" }));
    ok(await admin.from("deals").insert([{ ...base, title: "Drop deal", value: 50 }, { ...base, prospect_id: keep, title: "Keep deal" }]));
    ok(await admin.from("analyses").insert({ ...base, analysis_json: { summary: "fixture" } }));
    ok(await admin.from("outreach_messages").insert([{ ...base, channel: "email", content: "newest", updated_at: "2026-11-12T00:00:00Z" }, { ...base, prospect_id: keep, channel: "email", content: "oldest", updated_at: "2026-11-01T00:00:00Z" }]));
    ok(await admin.from("signals").insert({ ...base, kind: "hiring", summary: "fixture", source_url: "https://example.invalid", checked_at: new Date().toISOString(), dedupe_key: `${tag}-signal`, confidence: "low" }));
    ok(await admin.from("signal_monitors").insert({ ...base, kinds: ["hiring"] }));
    ok(await admin.from("agent_missions").insert({ id: mission, ...base, kind: "mission", title: tag, goal: "fixture", status: "completed" }));
    ok(await admin.from("agent_events").insert({ user_id: uid, prospect_id: drop, kind: "signal_detected", dedupe_key: `${tag}-event`, payload: {} }));
    ok(await admin.from("agent_routines").insert({ id: routine, user_id: uid, ...scope, name: tag, agent_id: "researcher", instruction: "Fixture", trigger_kind: "event", event_kind: "signal_detected" }));
    ok(await admin.from("routine_runs").insert({ user_id: uid, prospect_id: drop, routine_id: routine, trigger_key: `${tag}-run` }));
    ok(await admin.from("agency_tasks").insert({ user_id: uid, prospect_id: drop, title: tag }));
    ok(await admin.from("desk_alerts").insert({ ...base, alert_key: `${tag}-alert`, kind: "hiring" }));
    ok(await admin.from("leads").insert({ ...base, apollo_person_id: `${tag}-lead`, first_name: "Fixture" }));
    ok(await admin.from("verifications").insert({ ...base, source_kind: "outreach_message", source_id: crypto.randomUUID(), kind: "email", body_hash: tag, verdict: "pass" }));
    const list = (await admin.from("task_lists").select("id").eq("space_id", A).single()).data!;
    const status = (await admin.from("task_statuses").select("id").eq("space_id", A).eq("category", "todo").single()).data!;
    ok(await admin.from("tasks").insert({ org_id: org, space_id: A, list_id: list.id, status_id: status.id, title: tag, created_by: uid, prospect_id: drop }));
  }, 120_000);
  afterAll(async () => { if (s) await cleanupWorkFixtureOrgs(admin, [org]); }, 120_000);

  it("detects normalized domain matches only inside one client", async () => {
    const groups = (await client.rpc("prospect_duplicate_candidates", { _org: org, _space: A })).data as any[];
    expect(groups.flatMap((group) => group.prospects.map((p: { id: string }) => p.id))).toEqual(expect.arrayContaining([keep, drop]));
    expect(groups.flatMap((group) => group.prospects.map((p: { id: string }) => p.id))).not.toContain(foreign);
  });

  it("refuses service calls without auth.uid and callers with member or missing scope roles without changing rows", async () => {
    const args = { _keep: emptyKeep, _drop: emptyDrop };
    expect((await admin.rpc("prospect_merge", args)).error?.code).toBe("42501");
    try {
      ok(await admin.from("members").update({ role: "member" }).eq("org_id", org).eq("user_id", uid));
      expect((await client.rpc("prospect_merge", args)).error?.code).toBe("42501");
      ok(await admin.from("space_members").delete().eq("space_id", A).eq("user_id", uid));
      expect((await client.rpc("rover_scope_role", { _org: org, _space: A })).data).toBeNull();
      expect((await client.rpc("prospect_merge", args)).error?.code).toBe("42501");
      const rows = await admin.from("prospects").select("id,tags").in("id", [emptyKeep, emptyDrop]);
      ok(rows);
      expect(rows.data).toHaveLength(2);
      expect(rows.data?.every((row: { tags: string[] }) => row.tags.length === 0)).toBe(true);
      const audit = await admin.from("org_audit_events").select("id").eq("org_id", org).eq("action", "prospects.merged");
      ok(audit);
      expect(audit.data).toEqual([]);
    } finally {
      ok(await admin.from("members").update({ role: "owner" }).eq("org_id", org).eq("user_id", uid));
      ok(await admin.from("space_members").upsert({ org_id: org, space_id: A, user_id: uid }));
    }
  });

  it("moves every child, keeps newest outreach per channel and never crosses scope", async () => {
    expect((await client.rpc("prospect_merge", { _keep: keep, _drop: foreign })).error).not.toBeNull();
    expect((await admin.from("prospects").select("id").eq("id", foreign)).data).toHaveLength(1);
    const result = await client.rpc("prospect_merge", { _keep: keep, _drop: drop });
    expect(result.error).toBeNull();
    expect((await admin.from("prospects").select("id").eq("id", drop)).data).toEqual([]);
    for (const table of ["prospect_notes", "prospect_activities", "contacts", "analyses", "signals", "signal_monitors", "agent_missions", "agent_events", "routine_runs", "agency_tasks", "desk_alerts", "leads", "verifications", "tasks"] as const) {
      const column = table === "desk_alerts" ? "alert_key" : "id";
      expect((await admin.from(table).select(column).eq("prospect_id", keep)).data, table).toHaveLength(1);
      expect((await admin.from(table).select(column).eq("prospect_id", drop)).data, table).toEqual([]);
    }
    expect((await admin.from("deals").select("value").eq("prospect_id", keep)).data).toEqual([{ value: 50 }]);
    expect((await admin.from("outreach_messages").select("content").eq("prospect_id", keep)).data).toEqual([{ content: "newest" }]);
    expect((await admin.from("prospects").select("tags").eq("id", keep)).data?.[0]?.tags).toContain("Merged");
    expect((await admin.from("org_audit_events").select("action").eq("org_id", org).eq("action", "prospects.merged")).data).toHaveLength(1);
  });

  it("merges two prospects with empty tag lists without writing null", async () => {
    const result = await client.rpc("prospect_merge", { _keep: emptyKeep, _drop: emptyDrop });
    expect(result.error).toBeNull();
    expect((await admin.from("prospects").select("tags").eq("id", emptyKeep).single()).data?.tags).toEqual([]);
    expect((await admin.from("prospects").select("id").eq("id", emptyDrop)).data).toEqual([]);
  });
});
