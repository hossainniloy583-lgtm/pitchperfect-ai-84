import { it, expect, vi } from "vitest";
import { createClient } from "@supabase/supabase-js";
import type { Database, Json } from "@/integrations/supabase/types";
import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";

// Live checks on FIXTURE orgs only: direct team-library adds by owners/admins, member suggestions that wait unprocessed
// until review, org quotas, private org files, Ask in a space, and task-agent knowledge receipts.
// No network fetch and no model call: crawling and fact extraction are stubbed, and the task agent's model is mocked.
const ai = vi.hoisted(() => ({ next: "{}" }));
vi.mock("../ai.server", async (original) => ({ ...(await original<typeof import("../ai.server")>()), callAi: async () => ai.next }));

const sessionPath = `${homedir()}/.cache/lovable-auth/session.json`;
const session = process.env["LOVABLE_BROWSER_SUPABASE_SESSION_JSON"] || (existsSync(sessionPath) ? JSON.stringify(JSON.parse(readFileSync(sessionPath, "utf8")).session) : undefined);

it.skipIf(!session)("live team sources: add vs suggest, review, quotas, files, Ask in a space, task-agent receipts", async () => {
  if (!session) throw new Error("Session required");
  const s = JSON.parse(session) as { access_token: string; user: { id: string } };
  const url = process.env["SUPABASE_URL"], key = process.env["SUPABASE_PUBLISHABLE_KEY"], adminKey = process.env["SUPABASE_SERVICE_ROLE_KEY"];
  if (!url || !key || !adminKey) throw new Error("Configuration missing");
  const client = createClient<Database>(url, key, { auth: { persistSession: false }, global: { headers: { Authorization: `Bearer ${s.access_token}` } } });
  const admin = createClient<Database>(url, adminKey, { auth: { persistSession: false } });
  const ok = (r: { error: unknown }) => expect(r.error).toBeNull();
  const uid = s.user.id, other = crypto.randomUUID();
  const org = crypto.randomUUID(), foreign = crypto.randomUUID(), space = crypto.randomUUID(), hidden = crypto.randomUUID();
  const tag = `teamsrcfixture${Date.now().toString(36).replace(/\d/g, (d) => "abcdefghij"[Number(d)]!)}`;
  const src = await import("../org-sources.server");
  const org3 = await import("../org-knowledge.server");
  const c = client as never;
  const setRole = async (role: string) => ok(await admin.from("members").update({ role }).eq("org_id", org).eq("user_id", uid));
  const limits = () => admin.from("rate_limits").delete().eq("subject", uid).in("action", ["knowledge_source", "org_knowledge", "knowledge_ask", "work_write", "work_comment", "write"]);
  let crawls = 0;
  const crawl = async (urls: string[]) => { crawls++; return { pages: [{ url: urls[0]!, title: "Pricing", text: `Our ${tag} retainer starts at 900 dollars per month and includes weekly reporting for every client.` }] }; };
  const noFacts = { ai: async () => ({ facts: [] }), crawl };
  const chunksOf = async (id: string) => (await admin.from("knowledge_chunks").select("id,user_id,org_id,space_id,text").eq("source_id", id)).data ?? [];
  const missionBefore = (await admin.from("agent_missions").select("id").eq("user_id", uid).eq("kind", "workspace").maybeSingle()).data;
  const settingsBefore = (await admin.from("desk_settings").select("agents_paused").eq("user_id", uid).maybeSingle()).data;
  const uses: string[] = [];
  try {
    await limits();
    ok(await admin.from("orgs").insert([{ id: org, name: `${tag} org`, created_by: uid }, { id: foreign, name: `${tag} foreign`, created_by: other }]));
    ok(await admin.from("members").insert([
      { org_id: org, user_id: uid, email: "ts@example.invalid", role: "owner" },
      { org_id: org, user_id: other, email: "ts-other@example.invalid", role: "member" },
      { org_id: foreign, user_id: other, email: "ts-other@example.invalid", role: "owner" },
    ]));
    ok(await admin.from("spaces").insert([{ id: space, org_id: org, name: `${tag} client`, kind: "client" }, { id: hidden, org_id: org, name: `${tag} hidden`, kind: "client" }]));
    ok(await admin.from("space_members").insert([{ org_id: org, space_id: space, user_id: uid }, { org_id: org, space_id: space, user_id: other }]));

    // ---------- 1. Owner adds directly: processed now, team-owned rows, org quota ----------
    const factAi = { ai: async () => ({ facts: [{ section: "services", label: "Onboarding fee", value: "The onboarding fee is 400 dollars", quote: `Our ${tag} onboarding fee is 400 dollars` }] }) };
    const text = await src.addOrgText(c, uid, { orgId: org, spaceId: null, title: `${tag} pricing notes`, text: `Our ${tag} onboarding fee is 400 dollars and it covers the first month of setup work.` }, factAi);
    expect(text.status).toBe("ready");
    const textRow = (await admin.from("knowledge_sources").select("*").eq("id", text.id!).single()).data!;
    expect(textRow).toMatchObject({ user_id: null, org_id: org, space_id: null, status: "ready", created_by: uid, pending: null });
    expect((await chunksOf(text.id!)).every((ch) => ch.user_id === null && ch.org_id === org && ch.space_id === null)).toBe(true);
    const extracted = (await admin.from("business_facts").select("user_id,org_id,status,source_id").eq("source_id", text.id!)).data ?? [];
    expect(extracted).toEqual([{ user_id: null, org_id: org, status: "proposed", source_id: text.id }]);

    // Owner uploads a team file scoped to one client space: knowledge-files/org/{org}/{id}.
    const up = await src.startOrgUpload(c, uid, { orgId: org, spaceId: space, name: `${tag}-guide.txt`, size: 120 });
    expect(up.mode).toBe("add");
    expect(up.path).toBe(`org/${org}/${up.id}`);
    ok(await client.storage.from("knowledge-files").uploadToSignedUrl(up.path, up.token, new Blob([`The ${tag} onboarding guide says every client gets a kickoff call within two working days of signing.`], { type: "text/plain" }), { contentType: "text/plain" }));
    const upDone = await src.finishOrgUpload(c, uid, up.id, noFacts);
    expect(upDone.status).toBe("ready");
    expect((await chunksOf(up.id)).every((ch) => ch.org_id === org && ch.space_id === space)).toBe(true);
    ok(await client.storage.from("knowledge-files").createSignedUrl(up.path, 60));
    await expect(src.finishOrgUpload(c, uid, up.id, noFacts)).rejects.toThrow(/already submitted/);

    // Owner website add crawls straight away.
    const site = await src.addOrgWebsite(c, uid, { orgId: org, spaceId: null, urls: ["https://example.com/pricing"], pages: 1 }, noFacts);
    expect(site.status).toBe("ready");
    expect(crawls).toBe(1);
    await expect(src.addOrgWebsite(c, uid, { orgId: org, spaceId: null, urls: ["http://127.0.0.1/admin"], pages: 1 }, noFacts)).rejects.toThrow(/public http/);

    // Org quota is atomic, org-wide and service-only.
    const count = (await admin.from("knowledge_sources").select("id", { count: "exact", head: true }).eq("org_id", org).is("deleted_at", null)).count!;
    const reserve = (db: typeof admin, max: number, bytes = 10, maxBytes = 200 * 1024 * 1024) => db.rpc("knowledge_reserve_org_source", { _org: org, _space: null as unknown as string, _actor: uid, _kind: "text", _title: "q", _bytes: bytes, _url: null as unknown as string, _mime: null as unknown as string, _status: "processing", _pending: null as unknown as Json, _max_sources: max, _max_bytes: maxBytes });
    expect((await reserve(admin, count)).error?.message).toMatch(/source_quota/);
    expect((await reserve(admin, 300, 201 * 1024 * 1024)).error?.message).toMatch(/storage_quota/);
    expect((await reserve(client as never, 300)).error).toBeTruthy();
    expect((await admin.rpc("knowledge_reserve_org_source", { _org: org, _space: crypto.randomUUID(), _actor: uid, _kind: "text", _title: "q", _bytes: 1, _url: null as unknown as string, _mime: null as unknown as string, _status: "processing", _pending: null as unknown as Json, _max_sources: 300, _max_bytes: 1e9 })).error?.message).toMatch(/space_not_found/);
    await expect(src.reserveOrgSource(admin as never, { orgId: org, spaceId: null, actor: uid, kind: "text", title: "x", bytes: 1, status: "processing" }).then(() => null)).resolves.toBeNull();
    // Clients still cannot write sources or chunks directly.
    expect((await client.from("knowledge_sources").insert({ org_id: org, kind: "text", title: "forged", status: "ready" } as never)).error).toBeTruthy();
    expect((await client.from("knowledge_sources").update({ status: "ready" }).eq("org_id", org).select("id")).data ?? []).toEqual([]);

    // ---------- 2. Member suggests: nothing is read, chunked or searchable until approved ----------
    await setRole("member");
    await limits();
    const sugText = await src.addOrgText(c, uid, { orgId: org, spaceId: space, title: `${tag} suggested refund policy`, text: `Our ${tag} refund window is thirty days for every retainer client, no questions asked.` }, noFacts);
    expect(sugText.status).toBe("proposed");
    const sugSite = await src.addOrgWebsite(c, uid, { orgId: org, spaceId: null, urls: ["https://example.com/about"], pages: 2 }, noFacts);
    expect(sugSite.status).toBe("proposed");
    expect(crawls).toBe(1); // not fetched on suggestion
    const sugUp = await src.startOrgUpload(c, uid, { orgId: org, spaceId: space, name: `${tag}-faq.txt`, size: 100 });
    expect(sugUp.mode).toBe("suggest");
    ok(await client.storage.from("knowledge-files").uploadToSignedUrl(sugUp.path, sugUp.token, new Blob([`Frequently asked: the ${tag} team replies to every client email within one business day.`], { type: "text/plain" }), { contentType: "text/plain" }));
    expect((await src.finishOrgUpload(c, uid, sugUp.id, noFacts)).status).toBe("proposed");
    for (const id of [sugText.id!, sugSite.id!, sugUp.id]) {
      expect((await admin.from("knowledge_sources").select("status,chunk_count").eq("id", id).single()).data).toEqual({ status: "proposed", chunk_count: 0 });
      expect(await chunksOf(id)).toEqual([]);
    }
    const searched = (await client.rpc("knowledge_search_org", { _q: `${tag} refund window`, _org: org, _space: space, _limit: 8 })).data ?? [];
    expect(searched.some((r) => r.source_id === sugText.id)).toBe(false);
    // Members cannot review, and cannot see someone else's suggestion or its file.
    await expect(src.reviewOrgSource(c, uid, { id: sugText.id!, decision: "approve" }, noFacts)).rejects.toThrow(/owners and admins/);
    const theirs = await src.reserveOrgSource(admin as never, { orgId: org, spaceId: null, actor: other, kind: "text", title: `${tag} theirs`, bytes: 10, status: "proposed", pending: { text: "secret suggestion text" } });
    const seen = ((await client.from("knowledge_sources").select("id").eq("org_id", org).eq("status", "proposed")).data ?? []).map((r) => r.id).sort();
    expect(seen).toEqual([sugText.id!, sugSite.id!, sugUp.id].sort());
    expect(seen).not.toContain(theirs);
    ok(await client.storage.from("knowledge-files").createSignedUrl(sugUp.path, 60)); // own suggestion's file
    const loaded = await org3.loadOrgKnowledge(c, org, space, uid);
    expect(loaded.usage).toBeNull(); // usage only for owners/admins
    expect(loaded.sources.find((x) => x.id === sugText.id)?.preview).toContain("refund window");

    // Guests get nothing.
    await setRole("guest");
    await expect(src.addOrgText(c, uid, { orgId: org, spaceId: null, title: "g", text: "guest text that is long enough" }, noFacts)).rejects.toThrow(/not found/);
    expect((await client.from("knowledge_sources").select("id").eq("org_id", org)).data ?? []).toEqual([]);

    // ---------- 3. Owner reviews: approve processes it, reject removes it, a second review is refused ----------
    await setRole("owner");
    await limits();
    const ownerView = await org3.loadOrgKnowledge(c, org, null, uid);
    expect(ownerView.sources.filter((x) => x.status === "proposed").map((x) => x.id).sort()).toEqual([sugText.id!, sugSite.id!, sugUp.id, theirs].sort());
    expect(ownerView.usage?.maxSources).toBe(300);
    expect(ownerView.usage?.maxBytes).toBe(200 * 1024 * 1024);
    const approvedUp = await src.reviewOrgSource(c, uid, { id: sugUp.id, decision: "approve" }, noFacts);
    expect(approvedUp.status).toBe("ready");
    expect((await admin.from("knowledge_sources").select("status,reviewed_by,pending").eq("id", sugUp.id).single()).data).toEqual({ status: "ready", reviewed_by: uid, pending: null });
    expect((await src.reviewOrgSource(c, uid, { id: sugSite.id!, decision: "approve" }, noFacts)).status).toBe("ready");
    expect(crawls).toBe(2); // fetched once, on approval
    expect((await src.reviewOrgSource(c, uid, { id: sugText.id!, decision: "approve" }, noFacts)).status).toBe("ready");
    await expect(src.reviewOrgSource(c, uid, { id: sugText.id!, decision: "reject" }, noFacts)).rejects.toThrow(/already reviewed|not found/);
    expect((await src.reviewOrgSource(c, uid, { id: theirs, decision: "reject" }, noFacts)).status).toBe("rejected");
    expect((await admin.from("knowledge_sources").select("status,deleted_at,pending").eq("id", theirs).single()).data).toMatchObject({ status: "rejected", pending: null });
    expect((await admin.from("knowledge_sources").select("deleted_at").eq("id", theirs).single()).data?.deleted_at).not.toBeNull();

    // Ask in the space cites the approved suggestion; another space never sees space-scoped sources.
    const material = await org3.retrieveOrgKnowledge(c, org, space, `${tag} replies to client email`);
    expect(material.some((m) => m.kind === "chunk" && m.source_id === sugUp.id)).toBe(true);
    const elsewhere = await org3.retrieveOrgKnowledge(c, org, hidden, `${tag} replies to client email`);
    expect(elsewhere.some((m) => m.source_id === sugUp.id || m.source_id === up.id)).toBe(false);

    // ---------- 4. Task-agent comments carry receipts (ids only) ----------
    if (settingsBefore?.agents_paused) ok(await admin.from("desk_settings").update({ agents_paused: false }).eq("user_id", uid));
    const fact = (await admin.from("business_facts").insert({ user_id: null, org_id: org, space_id: null, section: "services", label: `${tag} kickoff`, value: `Every ${tag} client gets a kickoff call`, source_kind: "manual", status: "confirmed", confirmed_at: new Date().toISOString(), checked_at: new Date().toISOString(), created_by: uid }).select("id").single()).data!;
    const list = (await admin.from("task_lists").select("id").eq("space_id", space).limit(1).single()).data!;
    const todo = (await admin.from("task_statuses").select("id").eq("space_id", space).eq("category", "todo").limit(1).single()).data!;
    const task = (await admin.from("tasks").insert({ org_id: org, space_id: space, list_id: list.id, status_id: todo.id, title: `Plan the ${tag} kickoff call`, created_by: uid }).select("id").single()).data!;
    ok(await admin.from("task_agent_assignees").insert({ task_id: task.id, org_id: org, space_id: space, agent_id: "researcher", assigned_by: uid }));
    const a = (await admin.from("task_agent_assignees").select("*").eq("task_id", task.id).single()).data!;
    ok(await admin.from("task_agent_assignees").update({ status: "running" }).eq("id", a.id));
    ai.next = JSON.stringify({ progress: "Read the task.", checklist_done: [], status_id: null, output: "Kickoff plan drafted." });
    const { runAssignment } = await import("../agents/workspace-agents.server");
    await runAssignment(admin, a);
    const comments = (await admin.from("task_comments").select("id,body,agent_id,used_knowledge").eq("task_id", task.id).order("created_at")).data ?? [];
    const output = comments.find((cm) => cm.body === "Kickoff plan drafted.")!;
    expect(output.used_knowledge).toContain(`fact:${fact.id}`);
    expect(output.used_knowledge.every((id) => /^(fact|offer|chunk|proof):[0-9a-f-]{36}$/.test(id))).toBe(true);
    expect(comments.find((cm) => cm.body === "Read the task.")?.used_knowledge).toEqual([]);
    uses.push(output.id);
    expect(((await admin.from("knowledge_uses").select("citation,output_kind").eq("output_id", output.id)).data ?? []).every((u) => u.output_kind === "task_comment")).toBe(true);
    // The member can read the receipt ids on the comment (task access), and never the text of private knowledge.
    expect((await client.from("task_comments").select("used_knowledge").eq("id", output.id).single()).data?.used_knowledge).toContain(`fact:${fact.id}`);
    // The runner RPC validates ids; humans cannot attach receipts.
    ok(await admin.from("task_agent_assignees").update({ status: "running" }).eq("id", a.id));
    expect((await admin.rpc("agent_task_command", { _assignment: a.id, _action: "comment", _data: { body: "bad", usedKnowledge: ["note:everything"] } })).error).toBeTruthy();
    ok(await client.rpc("work_command", { _action: "comment_add", _data: { taskId: task.id, body: `${tag} human`, mentions: [], usedKnowledge: [`fact:${fact.id}`] } as Json }));
    expect((await admin.from("task_comments").select("used_knowledge").eq("task_id", task.id).eq("body", `${tag} human`).single()).data?.used_knowledge).toEqual([]);
    expect((await admin.from("task_comments").insert({ task_id: task.id, org_id: org, author_id: uid, body: "forged receipt", used_knowledge: [`fact:${fact.id}`] })).error).toBeTruthy();
  } finally {
    await setRole("owner").catch(() => {});
    if (settingsBefore) await admin.from("desk_settings").update({ agents_paused: settingsBefore.agents_paused }).eq("user_id", uid);
    if (uses.length) await admin.from("knowledge_uses").delete().in("output_id", uses);
    if (!missionBefore) {
      const created = (await admin.from("agent_missions").select("id").eq("user_id", uid).eq("kind", "workspace")).data ?? [];
      for (const m of created) { await admin.from("agent_step_reservations").delete().eq("mission_id", m.id); await admin.from("agent_missions").delete().eq("id", m.id); }
    }
    await admin.from("agent_traces").delete().eq("org_id", org);
    const { data: files } = await admin.storage.from("knowledge-files").list(`org/${org}`, { limit: 100 });
    if (files?.length) await admin.storage.from("knowledge-files").remove(files.map((f) => `org/${org}/${f.name}`));
    await admin.from("orgs").delete().in("id", [org, foreign]);
    expect((await admin.from("orgs").select("id").in("id", [org, foreign])).data).toEqual([]);
    expect((await admin.from("knowledge_sources").select("id").eq("org_id", org)).data).toEqual([]);
    await limits();
  }
}, 300_000);
