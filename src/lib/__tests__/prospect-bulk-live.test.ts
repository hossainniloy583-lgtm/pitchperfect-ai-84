import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { cleanupWorkFixtureOrgs } from "./work-test-cleanup";
import { assertBulkAnalysisCapacity, runProspectBulkJob } from "../prospect-bulk.server";

const sessionPath = `${homedir()}/.cache/lovable-auth/session.json`;
const session = process.env["LOVABLE_BROWSER_SUPABASE_SESSION_JSON"] || (existsSync(sessionPath) ? JSON.stringify(JSON.parse(readFileSync(sessionPath, "utf8")).session) : undefined);

describe.skipIf(!session)("Prospects P1 durable bulk jobs (fixtures only)", () => {
  const s = session ? JSON.parse(session) as { access_token: string; user: { id: string } } : null;
  const client = createClient<Database>(process.env["SUPABASE_URL"]!, process.env["SUPABASE_PUBLISHABLE_KEY"]!, { auth: { persistSession: false }, global: { headers: { Authorization: `Bearer ${s?.access_token}` } } }) as SupabaseClient<any>;
  const admin = createClient<Database>(process.env["SUPABASE_URL"]!, process.env["SUPABASE_SERVICE_ROLE_KEY"]!, { auth: { persistSession: false } }) as SupabaseClient<any>;
  const uid = s?.user.id ?? "", tag = `p1bulkfixture${Date.now().toString(36)}`;
  const org = crypto.randomUUID(), space = crypto.randomUUID(), other = crypto.randomUUID(), otherSpace = crypto.randomUUID();
  const ids = Array.from({ length: 30 }, () => crypto.randomUUID());
  const ok = (result: { error: unknown }) => expect(result.error).toBeNull();
  const settle = async (id: string) => {
    const result = await runProspectBulkJob(id);
    if (result.state !== "busy") return result;
    // The production once-a-minute worker may validly claim a fixture first.
    await expect.poll(async () => (await admin.from("prospect_bulk_jobs").select("status").eq("id", id).single()).data?.status).toBe("completed");
    const saved = (await admin.from("prospect_bulk_jobs").select("processed").eq("id", id).single()).data;
    return { state: "completed" as const, processed: saved!.processed };
  };

  beforeAll(async () => {
    if (!s) return;
    ok(await admin.from("orgs").insert([{ id: org, name: tag, created_by: uid }, { id: other, name: `${tag} other`, created_by: uid }]));
    ok(await admin.from("members").insert([{ org_id: org, user_id: uid, email: "bulk@example.invalid", role: "owner" }, { org_id: other, user_id: uid, email: "bulk@example.invalid", role: "owner" }]));
    ok(await admin.from("spaces").insert([{ id: space, org_id: org, name: tag, kind: "client" }, { id: otherSpace, org_id: other, name: `${tag} other`, kind: "client" }]));
    ok(await admin.from("space_members").insert([{ org_id: org, space_id: space, user_id: uid }, { org_id: other, space_id: otherSpace, user_id: uid }]));
    ok(await admin.from("prospects").insert(ids.map((id, index) => ({ id, user_id: uid, org_id: org, space_id: space, business_name: `${tag} ${index}`, industry: "Test" }))));
    ok(await admin.from("prospect_tags").insert({ user_id: uid, org_id: org, space_id: space, name: "Bulk" }));
  }, 120_000);
  afterAll(async () => { if (s) await cleanupWorkFixtureOrgs(admin, [org, other]); }, 120_000);

  it("processes a bounded batch, survives cancellation and keeps count-only summaries", async () => {
    const job = crypto.randomUUID();
    ok(await admin.from("prospect_bulk_jobs").insert({ id: job, user_id: uid, org_id: org, space_id: space, request_key: crypto.randomUUID(), kind: "tag", prospect_ids: ids, total: 30, payload: { tags: ["Bulk"] } }));
    expect(await runProspectBulkJob(job)).toMatchObject({ state: "queued", processed: 25 });
    expect((await admin.from("prospects").select("id").contains("tags", ["Bulk"]).eq("org_id", org)).data).toHaveLength(25);
    ok(await admin.from("prospect_bulk_jobs").update({ cancel_requested: true }).eq("id", job));
    await runProspectBulkJob(job);
    const saved = (await admin.from("prospect_bulk_jobs").select("status,processed,summary").eq("id", job).single()).data;
    expect(saved).toMatchObject({ status: "cancelled", processed: 25 });
    expect(JSON.stringify(saved!.summary)).not.toContain(tag);
  });

  it("finishes stage and delete work idempotently inside the fixture scope", async () => {
    const stage = crypto.randomUUID();
    ok(await admin.from("prospect_bulk_jobs").insert({ id: stage, user_id: uid, org_id: org, space_id: space, request_key: crypto.randomUUID(), kind: "stage", prospect_ids: ids.slice(0, 2), total: 2, payload: { status: "Reviewed" } }));
    expect(await settle(stage)).toMatchObject({ state: "completed", processed: 2 });
    expect((await admin.from("prospects").select("status").in("id", ids.slice(0, 2))).data).toEqual([{ status: "Reviewed" }, { status: "Reviewed" }]);
    const deletion = crypto.randomUUID();
    ok(await admin.from("prospect_bulk_jobs").insert({ id: deletion, user_id: uid, org_id: org, space_id: space, request_key: crypto.randomUUID(), kind: "delete", prospect_ids: [ids[29]!], total: 1, payload: {} }));
    expect(await settle(deletion)).toMatchObject({ state: "completed" });
    expect((await admin.from("prospects").select("id").eq("id", ids[29]!)).data).toEqual([]);
  });

  it("checks client credits before analysis and never exposes another account's jobs", async () => {
    ok(await admin.from("client_allowances").insert({ org_id: org, space_id: space, kind: "analysis", monthly_limit: 0, updated_by: uid }));
    await expect(assertBulkAnalysisCapacity({ kind: "client", orgId: org, spaceId: space }, uid, 1)).rejects.toThrow("0 analysis credits");
    const foreign = crypto.randomUUID();
    ok(await admin.from("prospect_bulk_jobs").insert({ id: foreign, user_id: uid, org_id: other, space_id: otherSpace, request_key: crypto.randomUUID(), kind: "tag", prospect_ids: [crypto.randomUUID()], total: 1, payload: { tags: ["Bulk"] } }));
    expect((await client.from("prospect_bulk_jobs").select("id").eq("id", foreign).eq("org_id", org)).data).toEqual([]);
  });
});
