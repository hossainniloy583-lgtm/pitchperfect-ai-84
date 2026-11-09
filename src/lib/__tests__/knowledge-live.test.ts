import { it, expect } from "vitest";
import { createClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";

// Live Knowledge (K1) checks against the real database: owner-only reads, no client writes, client-scope
// isolation in search and retrieval, quota enforcement, and delete semantics. No model or network fetch.
const sessionPath = `${homedir()}/.cache/lovable-auth/session.json`;
const session = process.env["LOVABLE_BROWSER_SUPABASE_SESSION_JSON"] || (existsSync(sessionPath) ? JSON.stringify(JSON.parse(readFileSync(sessionPath, "utf8")).session) : undefined);

it.skipIf(!session)("live K1: library isolation, scope, quotas and deletion", async () => {
  if (!session) throw new Error("Session required");
  const s = JSON.parse(session) as { access_token: string; user: { id: string } };
  const url = process.env["SUPABASE_URL"], key = process.env["SUPABASE_PUBLISHABLE_KEY"], adminKey = process.env["SUPABASE_SERVICE_ROLE_KEY"];
  if (!url || !key || !adminKey) throw new Error("Configuration missing");
  const client = createClient<Database>(url, key, { auth: { persistSession: false }, global: { headers: { Authorization: `Bearer ${s.access_token}` } } });
  const admin = createClient<Database>(url, adminKey, { auth: { persistSession: false } });
  const { storeSourceText, deleteSourceData, retrieveKnowledge } = await import("../knowledge.server");

  const uid = s.user.id, outsider = crypto.randomUUID();
  const wsA = crypto.randomUUID(), wsB = crypto.randomUUID(), wsForeign = crypto.randomUUID();
  const tag = `k1fixture${Date.now()}`;
  const ok = (r: { error: unknown }) => expect(r.error).toBeNull();
  const reserve = (user: string, title: string, workspace: string | null, max = 100) => admin.rpc("knowledge_reserve_source", {
    _user: user, _kind: "text", _title: title, _workspace: workspace as string, _bytes: 100, _url: null as unknown as string, _mime: "text/plain", _max_sources: max, _max_bytes: 50 * 1024 * 1024,
  });
  const ids: string[] = [];
  try {
    ok(await admin.from("client_workspaces").insert([{ id: wsA, user_id: uid, name: `${tag} A` }, { id: wsB, user_id: uid, name: `${tag} B` }, { id: wsForeign, user_id: outsider, name: `${tag} foreign` }]));

    // Signed-in users cannot call the quota function or write library tables directly.
    const direct = await client.rpc("knowledge_reserve_source", { _user: uid, _kind: "text", _title: "x", _workspace: null as unknown as string, _bytes: 1, _url: null as unknown as string, _mime: null as unknown as string, _max_sources: 100000, _max_bytes: 1e12 });
    expect(direct.error).not.toBeNull();
    expect((await client.from("knowledge_sources").insert({ user_id: uid, kind: "text", title: "forged" }).select()).data ?? []).toHaveLength(0);
    // A workspace must belong to the user.
    expect((await reserve(uid, "bad", wsForeign)).error?.message).toContain("workspace_not_found");

    const mk = async (user: string, title: string, ws: string | null, text: string) => {
      const r = await reserve(user, title, ws);
      ok(r);
      const id = r.data as string;
      ids.push(id);
      await storeSourceText(admin, { id, user_id: user, workspace_id: ws, kind: "text", title, url: null }, text);
      return id;
    };
    const company = await mk(uid, `${tag} company`, null, `Our ${tag} onboarding takes two weeks for every client and includes a kickoff call.`);
    const a = await mk(uid, `${tag} A`, wsA, `Client A ${tag} onboarding uses the zebra workflow with weekly reports.`);
    const b = await mk(uid, `${tag} B`, wsB, `Client B ${tag} onboarding uses the falcon workflow and private pricing.`);
    const foreign = await mk(outsider, `${tag} foreign`, null, `Outsider ${tag} onboarding secret workflow.`);

    // Owner-only reads.
    const visible = (await client.from("knowledge_sources").select("id").in("id", ids)).data!.map((r) => r.id).sort();
    expect(visible).toEqual([company, a, b].sort());
    expect((await client.from("knowledge_chunks").select("id").eq("source_id", foreign)).data).toHaveLength(0);
    expect((await client.from("knowledge_chunks").update({ text: "tampered" }).eq("source_id", company).select()).data ?? []).toHaveLength(0);
    expect((await client.from("knowledge_chunks").delete().eq("source_id", company).select()).data ?? []).toHaveLength(0);
    expect((await admin.from("knowledge_chunks").select("text").eq("source_id", company).single()).data!.text).toContain("two weeks");

    // Search scope: company + selected client only, never another client or another user.
    const search = async (ws: string | null) => ((await client.rpc("knowledge_search", { _q: `${tag} onboarding workflow`, _workspace: ws as string, _limit: 8 })).data ?? []).map((r) => r.source_id);
    const inA = await search(wsA);
    expect(inA).toEqual(expect.arrayContaining([company, a]));
    expect(inA).not.toContain(b);
    expect(inA).not.toContain(foreign);
    const inCompany = await search(null);
    expect(inCompany).toContain(company);
    expect(inCompany).not.toContain(a);
    expect(inCompany).not.toContain(b);
    expect((await admin.rpc("knowledge_search", { _q: `${tag} onboarding`, _workspace: null as unknown as string, _limit: 8 })).data ?? []).toHaveLength(0); // no auth.uid() → nothing

    // Retrieval for Ask: confirmed facts from company + selected client only.
    const now = new Date().toISOString();
    ok(await admin.from("business_facts").insert([
      { user_id: uid, workspace_id: null, section: "faq", label: `${tag} company fact`, value: "Company onboarding", status: "confirmed", confirmed_at: now, source_kind: "text", source_id: company, quote: "onboarding takes two weeks" },
      { user_id: uid, workspace_id: wsA, section: "faq", label: `${tag} A fact`, value: "Zebra onboarding", status: "confirmed", confirmed_at: now, source_kind: "manual" },
      { user_id: uid, workspace_id: wsB, section: "faq", label: `${tag} B fact`, value: "Falcon onboarding", status: "confirmed", confirmed_at: now, source_kind: "manual" },
      { user_id: uid, workspace_id: null, section: "faq", label: `${tag} proposed`, value: "Unconfirmed onboarding", status: "proposed", source_kind: "text", source_id: company, quote: "includes a kickoff call" },
    ]));
    const mat = await retrieveKnowledge(client, uid, wsA, `${tag} onboarding workflow`);
    const text = mat.map((m) => m.text).join("\n");
    expect(text).toContain("Zebra");
    expect(text).toContain("two weeks");
    expect(text).not.toContain("Falcon");
    expect(text).not.toContain("falcon");
    expect(text).not.toContain("Unconfirmed");
    expect(text).not.toContain("Outsider");

    // Quota: reservation refuses past the limit.
    const { count } = await admin.from("knowledge_sources").select("id", { count: "exact", head: true }).eq("user_id", uid).is("deleted_at", null);
    expect((await reserve(uid, "over", null, count ?? 0)).error?.message).toContain("source_quota");

    // Delete: chunks + unconfirmed suggestions removed, confirmed fact kept, source marked removed.
    await deleteSourceData(admin, uid, company);
    expect((await admin.from("knowledge_chunks").select("id").eq("source_id", company)).data).toHaveLength(0);
    const left = (await admin.from("business_facts").select("label,status").eq("source_id", company)).data!;
    expect(left.map((f) => f.status)).toEqual(["confirmed"]);
    expect((await admin.from("knowledge_sources").select("deleted_at").eq("id", company).single()).data!.deleted_at).not.toBeNull();
    expect(await search(null)).not.toContain(company);
    await expect(deleteSourceData(admin, outsider, a)).rejects.toThrow(); // cannot delete someone else's source
  } finally {
    await admin.from("business_facts").delete().like("label", `${tag}%`);
    if (ids.length) { await admin.from("knowledge_chunks").delete().in("source_id", ids); await admin.from("knowledge_sources").delete().in("id", ids); }
    await admin.from("client_workspaces").delete().in("id", [wsA, wsB, wsForeign]);
  }
}, 60_000);
