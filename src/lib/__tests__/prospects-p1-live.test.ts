import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { cleanupWorkFixtureOrgs } from "./work-test-cleanup";
import { runListProspectPage } from "../prospect-list.server";
import { prospectListInputSchema } from "../prospect-list";

const sessionPath = `${homedir()}/.cache/lovable-auth/session.json`;
const session = process.env["LOVABLE_BROWSER_SUPABASE_SESSION_JSON"] || (existsSync(sessionPath) ? JSON.stringify(JSON.parse(readFileSync(sessionPath, "utf8")).session) : undefined);

describe.skipIf(!session)("Prospects P1 server list (5,000 fixtures only)", () => {
  const s = session ? JSON.parse(session) as { access_token: string; user: { id: string } } : null;
  const client = createClient<Database>(process.env["SUPABASE_URL"]!, process.env["SUPABASE_PUBLISHABLE_KEY"]!, { auth: { persistSession: false }, global: { headers: { Authorization: `Bearer ${s?.access_token}` } } }) as SupabaseClient<any>;
  const admin = createClient<Database>(process.env["SUPABASE_URL"]!, process.env["SUPABASE_SERVICE_ROLE_KEY"]!, { auth: { persistSession: false } }) as SupabaseClient<any>;
  const uid = s?.user.id ?? "";
  const tag = `p1fixture${Date.now().toString(36)}`;
  const org = crypto.randomUUID(), space = crypto.randomUUID();
  const base = { _org: org, _space: space, _q: null, _stage: null, _priority: null, _industry: null, _starred: null, _min_score: null, _max_score: null, _has_contact: null, _activity_before: null, _activity_after: null, _assignee: null, _not_contacted: null, _no_reply_before: null };
  const ok = (result: { error: unknown }) => expect(result.error).toBeNull();

  beforeAll(async () => {
    if (!s) return;
    ok(await admin.from("orgs").insert({ id: org, name: `${tag} agency`, created_by: uid }));
    ok(await admin.from("members").insert({ org_id: org, user_id: uid, email: `${tag}@example.invalid`, role: "owner" }));
    ok(await admin.from("spaces").insert({ id: space, org_id: org, name: `${tag} client`, kind: "client" }));
    const rows = Array.from({ length: 5000 }, (_, i) => ({
      user_id: uid, org_id: org, space_id: space,
      business_name: i === 4999 ? `${tag} Unique Needle` : `${tag} Business ${String(i).padStart(4, "0")}`,
      industry: i % 2 ? "Restaurant" : "Dental", website: `https://fixture-${i}.example.invalid`, city: i % 3 ? "Dhaka" : "London",
      status: i % 2 ? "New" : "Reviewed", priority: i % 3 ? "High" : "Medium", opportunity_score: i % 101,
      starred: i % 10 === 0, created_at: new Date(Date.now() - i * 1000).toISOString(),
      last_activity_at: i % 2 || i % 10 === 0 ? new Date("2026-11-01T00:00:00Z").toISOString() : new Date("2026-10-01T00:00:00Z").toISOString(),
    }));
    for (let i = 0; i < rows.length; i += 1000) ok(await admin.from("prospects").insert(rows.slice(i, i + 1000)));
    const { data: first } = await admin.from("prospects").select("id").eq("org_id", org).eq("space_id", space).order("created_at").limit(1).single();
    ok(await admin.from("contacts").insert({ user_id: uid, org_id: org, space_id: space, prospect_id: first!.id, full_name: "Fixture contact" }));
  }, 120_000);

  afterAll(async () => { if (s) await cleanupWorkFixtureOrgs(admin, [org]); }, 120_000);

  it("returns stable 50-row keyset pages with no duplicate or omitted boundary row", async () => {
    const first = await client.rpc("prospect_list_page_v2", { ...base, _sort: "newest", _cursor_value: null, _cursor_id: null, _limit: 50 });
    ok(first);
    const page = first.data as { items: any[]; total: number };
    expect(page.items).toHaveLength(50);
    expect(page.total).toBe(5000);
    const last = page.items.at(-1);
    const second = await client.rpc("prospect_list_page_v2", { ...base, _sort: "newest", _cursor_value: last.created_at, _cursor_id: last.id, _limit: 50 });
    const next = second.data as { items: any[] };
    expect(next.items).toHaveLength(50);
    expect(next.items.some((row) => page.items.some((prior) => prior.id === row.id))).toBe(false);
    expect(next.items[0].created_at <= last.created_at).toBe(true);
  });

  it("searches name/domain/city and applies every item-one filter with counts", async () => {
    const needle = await client.rpc("prospect_list_page_v2", { ...base, _q: `%Unique Needle%`, _sort: "name", _cursor_value: null, _cursor_id: null, _limit: 50 });
    expect((needle.data as any).total).toBe(1);
    const domain = await client.rpc("prospect_list_page_v2", { ...base, _q: `%fixture-42.example%`, _sort: "newest", _cursor_value: null, _cursor_id: null, _limit: 50 });
    expect((domain.data as any).total).toBe(1);
    const filtered = await client.rpc("prospect_list_page_v2", { ...base, _stage: "Reviewed", _priority: "High", _industry: "Dental", _starred: true, _min_score: 20, _max_score: 80, _has_contact: false, _activity_after: "2026-10-15T00:00:00Z", _activity_before: "2026-11-15T00:00:00Z", _sort: "score", _cursor_value: null, _cursor_id: null, _limit: 50 });
    const filteredRows = (filtered.data as any).items;
    expect(filteredRows.length).toBeGreaterThan(0);
    for (const row of filteredRows) {
      expect(row.status).toBe("Reviewed"); expect(row.priority).toBe("High"); expect(row.industry).toBe("Dental");
      expect(row.starred).toBe(true); expect(row.has_contact).toBe(false); expect(row.opportunity_score).toBeGreaterThanOrEqual(20); expect(row.opportunity_score).toBeLessThanOrEqual(80);
    }
    const counts = await client.rpc("prospect_filter_counts_v2", { ...base, _stage: "New" });
    expect((counts.data as any).total).toBe(2500);
    expect((counts.data as any).stages.New).toBe(2500);
    expect((counts.data as any).industries.Restaurant).toBe(2500);
  });

  it("returns a search match through the same handler used by listProspectPage", async () => {
    const result = await runListProspectPage({
      ...prospectListInputSchema.parse({ q: `${tag} Unique Needle`, sort: "name" }),
      scope: { orgId: org, spaceId: space },
    }, { supabase: client, userId: uid });
    expect(result.total).toBe(1);
    expect(result.counts.total).toBe(1);
    expect(result.items.map((row) => row.business_name)).toEqual([`${tag} Unique Needle`]);
  });

  it("supports all five keyset sorts", async () => {
    for (const sort of ["newest", "score", "name", "activity", "due"] as const) {
      const first = await client.rpc("prospect_list_page_v2", { ...base, _sort: sort, _cursor_value: null, _cursor_id: null, _limit: 50 });
      const page = first.data as any;
      expect(page.items).toHaveLength(50);
      const last = page.items.at(-1);
      const value = sort === "score" ? String(last.opportunity_score ?? -1) : sort === "name" ? last.business_name.toLowerCase() : sort === "activity" ? last.last_activity_at ?? "1970-01-01T00:00:00+00:00" : sort === "due" ? last.next_action_due ?? "infinity" : last.created_at;
      const second = await client.rpc("prospect_list_page_v2", { ...base, _sort: sort, _cursor_value: value, _cursor_id: last.id, _limit: 50 });
      expect((second.data as any).items.some((row: any) => page.items.some((prior: any) => prior.id === row.id))).toBe(false);
    }
  });

  it("meets the 500 ms fixture database budget after warm-up", async () => {
    for (let i = 0; i < 2; i++) await client.rpc("prospect_list_page_v2", { ...base, _sort: "newest", _cursor_value: null, _cursor_id: null, _limit: 50 });
    const started = performance.now();
    const result = await client.rpc("prospect_list_page_v2", { ...base, _sort: "newest", _cursor_value: null, _cursor_id: null, _limit: 50 });
    const elapsed = performance.now() - started;
    ok(result);
    expect(elapsed).toBeLessThan(500);
  });
});
