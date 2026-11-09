import { it, expect } from "vitest";
import { createClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";

// Live K2 checks: one client's knowledge never reaches another client's context, usage logs hold ids only and
// can't be written by clients, and 3+ similar edits produce PROPOSED (never confirmed) Voice facts.
const sessionPath = `${homedir()}/.cache/lovable-auth/session.json`;
const session = process.env["LOVABLE_BROWSER_SUPABASE_SESSION_JSON"] || (existsSync(sessionPath) ? JSON.stringify(JSON.parse(readFileSync(sessionPath, "utf8")).session) : undefined);

it.skipIf(!session)("live K2: client-scope isolation, ids-only usage, proposals only", async () => {
  if (!session) throw new Error("Session required");
  const s = JSON.parse(session) as { access_token: string; user: { id: string } };
  const url = process.env["SUPABASE_URL"], key = process.env["SUPABASE_PUBLISHABLE_KEY"], adminKey = process.env["SUPABASE_SERVICE_ROLE_KEY"];
  if (!url || !key || !adminKey) throw new Error("Configuration missing");
  const client = createClient<Database>(url, key, { auth: { persistSession: false }, global: { headers: { Authorization: `Bearer ${s.access_token}` } } });
  const admin = createClient<Database>(url, adminKey, { auth: { persistSession: false } });
  const { getKnowledgeContext, recordKnowledgeUse } = await import("../knowledge-context.server");
  const { learnFromDraftEdit } = await import("../knowledge-learning.server");
  const uid = s.user.id, wsA = crypto.randomUUID(), wsB = crypto.randomUUID(), tag = `k2fixture${Date.now()}`;
  const ok = (r: { error: unknown }) => expect(r.error).toBeNull();
  const outputId = crypto.randomUUID();
  const ltag = tag.replace(/\d/g, (d) => "abcdefghij"[Number(d)]!); // digits would be scrubbed as PII
  const phrase = `zebra ${ltag} phrase`;
  try {
    ok(await admin.from("client_workspaces").insert([{ id: wsA, user_id: uid, name: `${tag} A` }, { id: wsB, user_id: uid, name: `${tag} B` }]));
    const ins = await admin.from("business_facts").insert([
      { user_id: uid, workspace_id: null, section: "services", label: `${tag} company price`, value: "Audit $500", status: "confirmed", source_kind: "manual" },
      { user_id: uid, workspace_id: wsA, section: "services", label: `${tag} A price`, value: "A retainer $900", status: "confirmed", source_kind: "manual" },
      { user_id: uid, workspace_id: wsB, section: "services", label: `${tag} B price`, value: "B retainer $1200", status: "confirmed", source_kind: "manual" },
      { user_id: uid, workspace_id: wsB, section: "voice", label: `${tag} B voice`, value: "B-only voice", status: "confirmed", source_kind: "manual" },
    ]).select("id,workspace_id");
    ok(ins);
    const byWs = (w: string | null) => (ins.data ?? []).filter((r) => r.workspace_id === w).map((r) => `fact:${r.id}`);

    for (const db of [undefined, client]) {
      const k = await getKnowledgeContext({ userId: uid, workspaceId: wsA, task: "analysis", query: `${tag} price`, ...(db ? { db: db as never } : {}) });
      expect(k.ids).toEqual(expect.arrayContaining([...byWs(null), ...byWs(wsA)]));
      for (const b of byWs(wsB)) expect(k.ids).not.toContain(b);
      expect(k.prompt).not.toContain("B retainer");
      expect(k.prompt).not.toContain("B-only voice");
      const company = await getKnowledgeContext({ userId: uid, workspaceId: null, task: "analysis", query: `${tag} price`, ...(db ? { db: db as never } : {}) });
      expect(company.prompt).not.toContain("A retainer");
    }

    // Usage log: ids only, service-written; clients can read own rows but not write.
    await recordKnowledgeUse(uid, "analysis", outputId, [...byWs(null), "not-an-id"]);
    const uses = await client.from("knowledge_uses").select("*").eq("output_id", outputId);
    expect(uses.data?.map((u) => u.citation)).toEqual(byWs(null));
    expect(JSON.stringify(uses.data)).not.toContain("Audit $500");
    const forged = await client.from("knowledge_uses").insert({ user_id: uid, citation: byWs(null)[0]!, output_kind: "analysis", output_id: outputId } as never).select();
    expect(forged.data ?? []).toHaveLength(0);

    // Learns from edits: 2 edits → nothing; 3rd similar edit → one PROPOSED voice fact.
    const edit = (n: number) => learnFromDraftEdit(uid, "writer", null, `Hi. ${phrase}. Point ${n}.`, `Hi. Point ${n}.`);
    expect(await edit(1)).toBe(0);
    expect(await edit(2)).toBe(0);
    expect(await edit(3)).toBeGreaterThan(0);
    const proposed = await admin.from("business_facts").select("status,section").eq("user_id", uid).eq("source_kind", "learned").ilike("label", `%${ltag}%`);
    expect(proposed.data?.length).toBeGreaterThan(0);
    expect(proposed.data?.every((p) => p.status === "proposed" && p.section === "voice")).toBe(true);
  } finally {
    await admin.from("knowledge_uses").delete().eq("output_id", outputId);
    await admin.from("business_facts").delete().eq("user_id", uid).ilike("label", `%${tag}%`);
    await admin.from("business_facts").delete().eq("user_id", uid).ilike("label", `%${ltag}%`);
    await admin.from("agent_draft_edits").delete().eq("user_id", uid).ilike("before_body", `%${ltag}%`);
    await admin.from("client_workspaces").delete().in("id", [wsA, wsB]);
  }
}, 60_000);
