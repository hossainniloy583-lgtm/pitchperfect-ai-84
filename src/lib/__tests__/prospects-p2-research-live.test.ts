import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import { cleanupWorkFixtureOrgs } from "./work-test-cleanup";
import { runProspectResearch, type ResearchDependencies } from "../prospect-research.server";
import type { ResearchPage } from "../prospect-research";

const url = process.env["SUPABASE_URL"]!;
const anon = process.env["SUPABASE_PUBLISHABLE_KEY"]!;
const service = process.env["SUPABASE_SERVICE_ROLE_KEY"]!;

type Db = SupabaseClient<any>; // eslint-disable-line @typescript-eslint/no-explicit-any

function recorder(events: string[]) {
  return async <T,>(_scope: unknown, _user: string, _kind: unknown, key: string, _ref: unknown, work: () => Promise<{ charge: boolean; value: T }>) => {
    events.push(`reserve:${key}`);
    try {
      const result = await work();
      if (result.charge) events.push(`settle:${key}`);
      return result.value;
    } catch (error) {
      events.push(`release:${key}`);
      throw error;
    }
  };
}

function mockedCrawl(onlyCareers = false) {
  const recent = new Date().toISOString();
  const fetcher = vi.fn<typeof fetch>(async raw => {
    const target = new URL(String(raw));
    if (target.pathname === "/robots.txt") return new Response("User-agent: *\nAllow: /");
    if (target.pathname === "/careers") return new Response(`<title>Fixture careers</title><time datetime="${recent}">Open roles</time><a href="/jobs/manager">Sales Manager</a><p>Restaurant software Dhaka</p>`, { headers: { "content-type": "text/html" } });
    const links = onlyCareers ? '<a href="/careers">Careers</a>' : ["about", "services", "pricing", "careers", "blog"].map(path => `<a href="/${path}">${path}</a>`).join("");
    return new Response(`<title>Fixture Restaurant</title><p>Restaurant software Dhaka</p>${links}`, { headers: { "content-type": "text/html" } });
  });
  return { fetcher, resolve: async () => ["93.184.216.34"] };
}

function mockedAI() {
  return vi.fn(async (pages: ResearchPage[]) => {
    const page = pages[0]!;
    return [
      { text: "Fixture sourced claim", status: "observed", quote: "Restaurant software Dhaka", sources: [{ url: page.url, fetched_at: page.fetched_at, source_date: page.source_date }] },
      { text: "Unsupported claim without a source", status: "inferred", quote: "", sources: [] },
    ];
  });
}

describe.skipIf(!url || !service)("Prospects P2 research (fixture user, mocked crawl/AI/credits)", () => {
  const admin = createClient<Database>(url, service, { auth: { persistSession: false } }) as Db;
  const tag = `p2researchfixture${Date.now().toString(36)}`;
  const org = crypto.randomUUID(), space = crypto.randomUUID();
  const password = crypto.randomUUID();
  let uid = "", client: Db;

  const ok = (result: { error: unknown }) => expect(result.error).toBeNull();
  const setPlan = async (plan: string) => ok(await admin.from("subscriptions").upsert({ user_id: uid, plan, status: "active" }, { onConflict: "user_id" }));
  const addProspect = async (suffix: string, website = "https://fixture-p2.example/") => {
    const id = crypto.randomUUID();
    ok(await admin.from("prospects").insert({ id, user_id: uid, org_id: org, space_id: space, business_name: `${tag} ${suffix}`, industry: "Restaurant", city: "Dhaka", country: "", website }));
    return id;
  };
  const deps = (events: string[], onlyCareers = false) => {
    const crawl = mockedCrawl(onlyCareers);
    return { ...crawl, generate: mockedAI(), charge: recorder(events), capacity: vi.fn(async () => {}) } satisfies ResearchDependencies;
  };
  const input = (prospectId: string, mode: "local" | "agency_audit" | "b2b_account" = "local") => ({
    prospect_id: prospectId, research_mode: mode, request_id: crypto.randomUUID(), scope: { orgId: org, spaceId: space },
  });

  beforeAll(async () => {
    const email = `${tag}@example.invalid`;
    const made = await admin.auth.admin.createUser({ email, password, email_confirm: true });
    if (made.error || !made.data.user) throw new Error("fixture user creation failed");
    uid = made.data.user.id;
    client = createClient<Database>(url, anon, { auth: { persistSession: false } }) as Db;
    ok(await client.auth.signInWithPassword({ email, password }));
    ok(await admin.from("orgs").insert({ id: org, name: tag, created_by: uid }));
    ok(await admin.from("members").insert({ org_id: org, user_id: uid, email, role: "owner" }));
    ok(await admin.from("spaces").insert({ id: space, org_id: org, name: `${tag} client`, kind: "client" }));
    ok(await admin.from("space_members").insert({ org_id: org, space_id: space, user_id: uid }));
    await setPlan("Free");
  }, 120_000);

  afterAll(async () => {
    try {
      await cleanupWorkFixtureOrgs(admin, [org]);
    } finally {
      if (uid) await admin.auth.admin.deleteUser(uid);
    }
  }, 120_000);

  it("gates modes by the fixture subscription without crawling or charging denied modes", async () => {
    const prospect = await addProspect("modes"), events: string[] = [], d = deps(events);
    await runProspectResearch(input(prospect), { supabase: client, userId: uid }, d);
    const calls = d.fetcher.mock.calls.length, capacityCalls = d.capacity.mock.calls.length;
    await expect(runProspectResearch(input(prospect, "agency_audit"), { supabase: client, userId: uid }, d)).rejects.toThrow("Free allows Local");
    await expect(runProspectResearch(input(prospect, "b2b_account"), { supabase: client, userId: uid }, d)).rejects.toThrow("Free allows Local");
    expect(d.fetcher).toHaveBeenCalledTimes(calls);
    expect(d.capacity).toHaveBeenCalledTimes(capacityCalls);
    await setPlan("Starter");
    const paid = await runProspectResearch(input(prospect, "agency_audit"), { supabase: client, userId: uid }, d);
    expect(paid.run_id).toEqual(expect.any(String));
    expect(events.filter(event => event.startsWith("settle:"))).toHaveLength(2);
  });

  it("saves at most the Starter homepage-plus-three page group using only stub responses", async () => {
    await setPlan("Starter");
    const prospect = await addProspect("page-limit"), events: string[] = [], d = deps(events);
    const result = await runProspectResearch(input(prospect, "b2b_account"), { supabase: client, userId: uid }, d);
    expect(result.pages_read).toBe(4);
    expect(d.fetcher).toHaveBeenCalledTimes(5); // robots + homepage + three internal pages
    const saved = await admin.from("prospect_research_runs").select("report").eq("id", result.run_id).single();
    ok(saved);
    expect((saved.data!.report as { pages: unknown[] }).pages).toHaveLength(4);
  });

  it("refuses SSRF before fetching and records mock reservation release rather than settlement", async () => {
    await setPlan("Free");
    const prospect = await addProspect("ssrf", "http://127.0.0.1/"), events: string[] = [], d = deps(events);
    await expect(runProspectResearch(input(prospect), { supabase: client, userId: uid }, d)).rejects.toThrow("SSRF");
    expect(d.fetcher).not.toHaveBeenCalled();
    expect(d.generate).not.toHaveBeenCalled();
    expect(events.some(event => event.startsWith("release:"))).toBe(true);
    expect(events.some(event => event.startsWith("settle:"))).toBe(false);
  });

  it("drops the mocked AI claim without a source before saving", async () => {
    const prospect = await addProspect("claims"), events: string[] = [], d = deps(events);
    const result = await runProspectResearch(input(prospect), { supabase: client, userId: uid }, d);
    const saved = await admin.from("prospect_research_runs").select("report").eq("id", result.run_id).single();
    ok(saved);
    const claims = (saved.data!.report as { claims: Array<{ text: string; sources: unknown[] }> }).claims;
    expect(claims).toHaveLength(1);
    expect(claims[0]).toMatchObject({ text: "Fixture sourced claim" });
    expect(claims[0]!.sources).toHaveLength(1);
  });

  it("stores hiring and manually supplied review signals with source dates", async () => {
    const prospect = await addProspect("signals"), events: string[] = [], d = deps(events, true);
    const sourceDate = new Date().toISOString();
    await runProspectResearch({ ...input(prospect), reviews: { text: "Fixture review text", url: "https://reviews.example/fixture", source_date: sourceDate } }, { supabase: client, userId: uid }, d);
    const signals = await admin.from("prospect_signals").select("kind,url,observed_at,source_date").eq("prospect_id", prospect);
    ok(signals);
    expect(signals.data).toEqual(expect.arrayContaining([
      expect.objectContaining({ kind: "hiring", source_date: expect.any(String), observed_at: expect.any(String) }),
      expect.objectContaining({ kind: "reviews", url: "https://reviews.example/fixture", source_date: expect.any(String) }),
    ]));
  });

  it("persists Fit and Timing estimates with sourced factors", async () => {
    const prospect = await addProspect("scores"), events: string[] = [], d = deps(events, true);
    const result = await runProspectResearch({ ...input(prospect), ideal_client_brief: { industry: "Restaurant", size: "", services: "software", location: "Dhaka" } }, { supabase: client, userId: uid }, d);
    expect(result).toMatchObject({ fit: 75, timing: 40 });
    const saved = await admin.from("prospects").select("fit_score,timing_score,score_factors,scored_at").eq("id", prospect).single();
    ok(saved);
    expect(saved.data!).toMatchObject({ fit_score: 75, timing_score: 40, scored_at: expect.any(String) });
    const factors = saved.data!.score_factors as { fit: Array<{ sources: unknown[] }>; timing: Array<{ sources: unknown[] }> };
    expect(factors.fit).toHaveLength(4);
    expect(factors.timing).toHaveLength(3);
    expect(factors.fit.filter(factor => factor.sources.length)).not.toHaveLength(0);
    expect(factors.timing.find(factor => factor.sources.length)).toBeDefined();
  });

  it("refuses out-of-credits research before crawl, AI or charge", async () => {
    const prospect = await addProspect("no-credits"), events: string[] = [], d = deps(events);
    d.capacity.mockRejectedValueOnce(new Error("out of credits"));
    await expect(runProspectResearch(input(prospect), { supabase: client, userId: uid }, d)).rejects.toThrow("out of credits");
    expect(d.fetcher).not.toHaveBeenCalled();
    expect(d.generate).not.toHaveBeenCalled();
    expect(events).toEqual([]);
  });
});
