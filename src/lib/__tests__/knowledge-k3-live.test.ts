import { it, expect } from "vitest";
import { createClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";

// Live K3 checks on FIXTURE orgs only: role + space RLS for org knowledge, guest exclusion, server-only writes,
// exactly-one-owner, publish = independent copy, suggestions → owner/admin review, org-only workspace context,
// opt-in for personal features, and private org files.
const sessionPath = `${homedir()}/.cache/lovable-auth/session.json`;
const session = process.env["LOVABLE_BROWSER_SUPABASE_SESSION_JSON"] || (existsSync(sessionPath) ? JSON.stringify(JSON.parse(readFileSync(sessionPath, "utf8")).session) : undefined);

it.skipIf(!session)("live K3: org knowledge roles, spaces, copies, suggestions, context and files", async () => {
  if (!session) throw new Error("Session required");
  const s = JSON.parse(session) as { access_token: string; user: { id: string } };
  const url = process.env["SUPABASE_URL"], key = process.env["SUPABASE_PUBLISHABLE_KEY"], adminKey = process.env["SUPABASE_SERVICE_ROLE_KEY"];
  if (!url || !key || !adminKey) throw new Error("Configuration missing");
  const client = createClient<Database>(url, key, { auth: { persistSession: false }, global: { headers: { Authorization: `Bearer ${s.access_token}` } } });
  const admin = createClient<Database>(url, adminKey, { auth: { persistSession: false } });
  const ok = (r: { error: unknown }) => expect(r.error).toBeNull();
  const deny = (r: { error: unknown }) => expect(r.error).toBeTruthy();
  const uid = s.user.id, other = crypto.randomUUID();
  const org = crypto.randomUUID(), foreign = crypto.randomUUID(), spaceA = crypto.randomUUID(), spaceB = crypto.randomUUID(), foreignSpace = crypto.randomUUID();
  const tag = `kthreefixture${Date.now().toString(36).replace(/\d/g, (d) => "abcdefghij"[Number(d)]!)}`;
  const org3 = await import("../org-knowledge.server");
  const { getKnowledgeContext } = await import("../knowledge-context.server");
  const c = client as never;
  const setRole = async (role: string) => ok(await admin.from("members").update({ role }).eq("org_id", org).eq("user_id", uid));
  const visible = async () => ((await client.from("business_facts").select("id,label,status").in("org_id", [org, foreign])).data ?? []).map((r) => r.label);
  const { data: prof } = await admin.from("profiles").select("knowledge_use_org").eq("id", uid).maybeSingle();
  const personalIds: string[] = [];
  const objects: string[] = [];
  try {
    ok(await admin.from("orgs").insert([{ id: org, name: `${tag} org`, created_by: uid }, { id: foreign, name: `${tag} foreign`, created_by: other }]));
    ok(await admin.from("members").insert([
      { org_id: org, user_id: uid, email: "k3@example.invalid", role: "owner" },
      { org_id: org, user_id: other, email: "k3-other@example.invalid", role: "member" },
      { org_id: foreign, user_id: other, email: "k3-other@example.invalid", role: "owner" },
    ]));
    ok(await admin.from("spaces").insert([{ id: spaceA, org_id: org, name: `${tag} A`, kind: "client" }, { id: spaceB, org_id: org, name: `${tag} B`, kind: "client" }, { id: foreignSpace, org_id: foreign, name: "F", kind: "client" }]));
    ok(await admin.from("space_members").insert({ org_id: org, space_id: spaceA, user_id: uid }));
    const base = { user_id: null, source_kind: "manual", section: "faq" };
    ok(await admin.from("business_facts").insert([
      { ...base, org_id: org, space_id: null, label: `${tag} wide`, value: "Team refund policy: 30 days", status: "confirmed" },
      { ...base, org_id: org, space_id: spaceA, label: `${tag} spaceA`, value: "Space A turnaround five days", status: "confirmed" },
      { ...base, org_id: org, space_id: spaceB, label: `${tag} spaceB`, value: "Space B secret pricing", status: "confirmed" },
      { ...base, org_id: org, space_id: null, label: `${tag} othersuggestion`, value: "pending", status: "proposed", created_by: other },
      { ...base, org_id: foreign, space_id: null, label: `${tag} foreign`, value: "Foreign org fact", status: "confirmed" },
    ] as never));

    // Exactly one owner, and a space must belong to the row's org.
    deny(await admin.from("business_facts").insert({ ...base, org_id: org, user_id: uid, label: "both", value: "x", status: "confirmed" } as never));
    deny(await admin.from("business_facts").insert({ ...base, label: "neither", value: "x", status: "confirmed" } as never));
    deny(await admin.from("business_facts").insert({ ...base, org_id: org, space_id: foreignSpace, label: "cross", value: "x", status: "confirmed" } as never));

    // Owner: every space + pending suggestions; never the foreign org.
    let seen = await visible();
    expect(seen).toEqual(expect.arrayContaining([`${tag} wide`, `${tag} spaceA`, `${tag} spaceB`, `${tag} othersuggestion`]));
    expect(seen).not.toContain(`${tag} foreign`);

    // Member: org-wide + spaces they belong to; no one else's suggestions.
    await setRole("member");
    seen = await visible();
    expect(seen).toEqual(expect.arrayContaining([`${tag} wide`, `${tag} spaceA`]));
    for (const hidden of [`${tag} spaceB`, `${tag} othersuggestion`, `${tag} foreign`]) expect(seen).not.toContain(hidden);
    // Members can't publish/create/review; they can suggest, and see only their own suggestion.
    await expect(org3.createOrgFact(c, uid, { orgId: org, spaceId: null, section: "faq", label: "x", value: "y" })).rejects.toThrow(/owners and admins/);
    const otherSuggestion = (await admin.from("business_facts").select("id").eq("org_id", org).eq("label", `${tag} othersuggestion`).single()).data!.id;
    await expect(org3.reviewOrgSuggestion(c, uid, { id: otherSuggestion, decision: "approve" })).rejects.toThrow(/owners and admins/);
    await expect(org3.suggestOrgFact(c, uid, { orgId: org, spaceId: spaceB, section: "faq", label: "x", value: "y" })).rejects.toThrow(/Space not found/);
    const mine = await org3.suggestOrgFact(c, uid, { orgId: org, spaceId: spaceA, section: "faq", label: `${tag} mysuggestion`, value: "Member suggestion" });
    expect(await visible()).toContain(`${tag} mysuggestion`);
    const mineRow = (await admin.from("business_facts").select("status,created_by,user_id").eq("id", mine.id).single()).data!;
    expect(mineRow).toMatchObject({ status: "proposed", created_by: uid, user_id: null });
    // Workspace context for a member: org + this space only, never another space and never personal knowledge.
    ok(await admin.from("business_facts").insert({ user_id: uid, workspace_id: null, section: "faq", label: `${tag} personal`, value: "Personal only note", status: "confirmed", source_kind: "manual" } as never));
    personalIds.push(...((await admin.from("business_facts").select("id").eq("user_id", uid).like("label", `${tag}%`)).data ?? []).map((r) => r.id));
    for (const db of [client, undefined]) {
      const k = await getKnowledgeContext({ userId: uid, workspaceId: null, mode: "org", org: { orgId: org, spaceId: spaceA }, task: "chat", query: `${tag} refund turnaround pricing`, ...(db ? { db: db as never } : {}) });
      expect(k.prompt).toContain("Team refund policy");
      expect(k.prompt).toContain("Space A turnaround");
      expect(k.prompt).not.toContain("Space B secret");
      expect(k.prompt).not.toContain("Personal only note");
      expect(k.prompt).not.toContain("Foreign org fact");
      expect(k.prompt).not.toContain("Member suggestion"); // proposals never reach agents
    }

    // Guest: nothing, and can't suggest.
    await setRole("guest");
    expect(await visible()).toEqual([]);
    await expect(org3.suggestOrgFact(c, uid, { orgId: org, spaceId: null, section: "faq", label: "x", value: "y" })).rejects.toThrow(/not found/);
    expect((await getKnowledgeContext({ userId: uid, workspaceId: null, mode: "org", org: { orgId: org, spaceId: spaceA }, task: "chat", query: "refund", db: client as never })).prompt).not.toContain("Team refund policy");

    // Owner again: review, publish copies, direct writes refused.
    await setRole("owner");
    await org3.reviewOrgSuggestion(c, uid, { id: mine.id, decision: "approve", value: "Member suggestion, edited" });
    expect((await admin.from("business_facts").select("status,reviewed_by,value").eq("id", mine.id).single()).data).toMatchObject({ status: "confirmed", reviewed_by: uid, value: "Member suggestion, edited" });
    await expect(org3.reviewOrgSuggestion(c, uid, { id: mine.id, decision: "reject" })).rejects.toThrow(/already reviewed/);
    const personal = personalIds[0]!;
    const pub = await org3.publishFact(c, uid, { factId: personal, orgId: org, spaceId: null });
    expect(pub.already).toBe(false);
    expect((await org3.publishFact(c, uid, { factId: personal, orgId: org, spaceId: null })).already).toBe(true);
    ok(await admin.from("business_facts").update({ value: "Personal changed later" }).eq("id", personal));
    const copy = (await admin.from("business_facts").select("user_id,org_id,value,published_from,status").eq("id", pub.id).single()).data!;
    expect(copy).toMatchObject({ user_id: null, org_id: org, value: "Personal only note", published_from: personal, status: "confirmed" });
    await expect(org3.publishFact(c, uid, { factId: personal, orgId: foreign, spaceId: null })).rejects.toThrow(/not found/);
    const forged = await client.from("business_facts").insert({ ...base, org_id: org, label: "forged", value: "x", status: "confirmed" } as never).select();
    expect(forged.data ?? []).toHaveLength(0);
    const upd = await client.from("business_facts").update({ value: "hijack" }).eq("id", pub.id).select();
    expect(upd.data ?? []).toHaveLength(0);
    const edited = await org3.editOrgFact(c, uid, { id: pub.id, label: `${tag} personal`, value: "Team corrected" });
    expect((await admin.from("business_facts").select("status").eq("id", pub.id).single()).data?.status).toBe("superseded");
    expect((await admin.from("business_facts").select("revision,supersedes_id").eq("id", edited.id).single()).data).toMatchObject({ revision: 2, supersedes_id: pub.id });

    // Personal features: org knowledge only with the opt-in AND exactly one org; personal facts win conflicts.
    ok(await admin.from("profiles").update({ knowledge_use_org: false }).eq("id", uid));
    const off = await getKnowledgeContext({ userId: uid, workspaceId: null, task: "analysis", query: `${tag} refund`, db: client as never });
    expect(off.prompt).not.toContain("Team refund policy");
    ok(await admin.from("profiles").update({ knowledge_use_org: true }).eq("id", uid));
    const nonGuestOrgs = ((await admin.from("members").select("org_id,role").eq("user_id", uid)).data ?? []).filter((m) => m.role !== "guest").length;
    const onCtx = await getKnowledgeContext({ userId: uid, workspaceId: null, task: "analysis", query: `${tag} refund`, db: client as never });
    if (nonGuestOrgs === 1) expect(onCtx.prompt).toContain("Team refund policy");
    else expect(onCtx.prompt).not.toContain("Team refund policy"); // more than one workspace → stays personal-only
    expect(onCtx.prompt).not.toContain("Space A turnaround"); // never space-scoped knowledge in personal features
    expect(onCtx.prompt).not.toContain("Team corrected"); // same section+label as a personal fact → personal wins

    // Org files: private, readable only with org-row access, never client-writable.
    const src = (await admin.from("knowledge_sources").insert({ user_id: null, org_id: org, space_id: spaceB, kind: "text", title: `${tag} B doc`, status: "ready" } as never).select("id").single()).data!;
    const path = `org/${org}/${src.id}`;
    ok(await admin.storage.from("knowledge-files").upload(path, new Blob(["space b"], { type: "text/plain" })));
    objects.push(path);
    ok(await admin.from("knowledge_sources").update({ file_path: path }).eq("id", src.id));
    ok(await client.storage.from("knowledge-files").createSignedUrl(path, 60)); // owner: all spaces
    await setRole("member");
    deny(await client.storage.from("knowledge-files").createSignedUrl(path, 60)); // member, not in space B
    deny(await client.storage.from("knowledge-files").upload(`org/${org}/${crypto.randomUUID()}`, new Blob(["x"]), { contentType: "text/plain" }));
    ok(await admin.from("knowledge_chunks").insert([{ source_id: src.id, user_id: null, org_id: org, space_id: spaceB, position: 0, text: `${tag} space b passage` }] as never));
    deny(await admin.from("knowledge_chunks").insert([{ source_id: src.id, user_id: null, org_id: org, space_id: null, position: 1, text: "scope mismatch" }] as never));
    const search = await client.rpc("knowledge_search_org", { _q: `${tag} passage`, _org: org, _space: spaceB, _limit: 5 });
    expect(search.data ?? []).toHaveLength(0); // RLS hides space B passages from a non-member
    await setRole("owner");
    expect(((await client.rpc("knowledge_search_org", { _q: `${tag} passage`, _org: org, _space: spaceB, _limit: 5 })).data ?? []).length).toBe(1);
    await org3.removeOrgSource(c, uid, src.id);
    objects.length = 0;
    expect((await admin.from("knowledge_chunks").select("id").eq("source_id", src.id)).data).toEqual([]);

    // Activity is body-free.
    const acts = (await admin.from("space_activity").select("detail").eq("org_id", org)).data ?? [];
    expect(acts.length).toBeGreaterThan(0);
    for (const a of acts) { expect(a.detail).not.toContain("refund"); expect(a.detail).not.toContain("Member suggestion"); expect(a.detail).not.toContain(tag); }
  } finally {
    // Cleanup must finish even when an assertion above fails. Keep it inside the same generous live-test
    // timeout: the old 120s budget could expire during these sequential calls and leave both orgs behind.
    if (objects.length) await admin.storage.from("knowledge-files").remove(objects);
    await admin.from("profiles").update({ knowledge_use_org: Boolean(prof?.knowledge_use_org) }).eq("id", uid);
    await admin.from("business_facts").delete().in("org_id", [org, foreign]);
    await admin.from("knowledge_chunks").delete().in("org_id", [org, foreign]);
    await admin.from("knowledge_sources").delete().in("org_id", [org, foreign]);
    if (personalIds.length) await admin.from("business_facts").delete().in("id", personalIds);
    await admin.from("orgs").delete().in("id", [org, foreign]);
    expect((await admin.from("business_facts").select("id").like("label", `${tag}%`)).data).toEqual([]);
    expect((await admin.from("orgs").select("id").in("id", [org, foreign])).data).toEqual([]);
  }
}, 300_000);
