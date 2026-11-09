/**
 * Knowledge K2: the single retrieval helper every AI feature uses. Server-only.
 * Scope is always the owner's company knowledge plus ONE client workspace — never another client's.
 * Reads go through the caller's RLS client when one is given (knowledge_search runs as the caller);
 * service callers (background agents) use owner-filtered service reads with the same scope.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  KNOWLEDGE_TOKEN_BUDGET, bannedPhrases, cite, doNotContactEntries, isAlwaysSection, relevance, renderKnowledgeBlock, trimToBudget,
  usedKnowledgeIds, voiceExamples, type KnowledgeItem, type KnowledgeTask,
} from "./knowledge-context";
import { keywords } from "./knowledge";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Db = SupabaseClient<any>;
async function adminDb(): Promise<Db> { return (await import("@/integrations/supabase/client.server")).supabaseAdmin as Db; }

export type KnowledgeContext = {
  items: KnowledgeItem[];
  prompt: string; // "" when the user has no knowledge → callers keep their current behaviour
  ids: string[];
  facts: { id: string; section: string; label: string; value: string; workspace_id: string | null }[]; // all confirmed facts in scope (for rules)
  banned: string[];
  voice: string[];
  doNotContact: string[];
  empty: boolean;
};

const MAX_CHUNKS = 6;
const OTHER_FACTS = 30;

export async function getKnowledgeContext(opts: {
  userId: string; workspaceId: string | null; task: KnowledgeTask; query: string; limit?: number; db?: Db; budget?: number;
}): Promise<KnowledgeContext> {
  const { userId, workspaceId, query } = opts;
  const caller = opts.db;
  const db = caller ?? (await adminDb());
  const scope = <T extends { or: (s: string) => T; is: (c: string, v: null) => T }>(q: T) => (workspaceId ? q.or(`workspace_id.is.null,workspace_id.eq.${workspaceId}`) : q.is("workspace_id", null));
  const { loadOffersForProspect } = await import("./offers.server");
  const [factsRes, offers, proofRes] = await Promise.all([
    scope(db.from("business_facts").select("id,section,label,value,workspace_id").eq("user_id", userId).eq("status", "confirmed").is("forgotten_at", null).limit(300)),
    loadOffersForProspect(db, userId, workspaceId),
    scope(db.from("proof_items").select("id,kind,title,detail,metric,source_url,file_path,workspace_id").eq("user_id", userId).limit(100)),
  ]);
  const facts = ((factsRes.data ?? []) as KnowledgeContext["facts"]).filter((f) => !f.workspace_id || f.workspace_id === workspaceId);
  const chunks = await searchChunks(db, Boolean(caller), userId, workspaceId, query, Math.min(MAX_CHUNKS, opts.limit ?? MAX_CHUNKS));

  const items: KnowledgeItem[] = [];
  const ranked = facts.map((f) => ({ f, s: relevance(query, `${f.label} ${f.value}`) }));
  for (const { f, s } of ranked.filter((r) => isAlwaysSection(r.f.section))) items.push({ cid: cite("fact", f.id), kind: "fact", authority: "authoritative", section: f.section, title: f.label, text: String(f.value).slice(0, 600), score: s + 1 });
  for (const { f, s } of ranked.filter((r) => !isAlwaysSection(r.f.section)).sort((a, b) => b.s - a.s).slice(0, OTHER_FACTS)) items.push({ cid: cite("fact", f.id), kind: "fact", authority: "authoritative", section: f.section, title: f.label, text: String(f.value).slice(0, 600), score: s });
  for (const o of offers) if (o.id) items.push({
    cid: cite("offer", o.id), kind: "offer", authority: "authoritative", title: o.service_name,
    text: [o.description, o.typical_pricing && `Price: ${o.typical_pricing}`, o.ideal_customer && `For: ${o.ideal_customer}`, o.disqualifiers && `Disqualifiers: ${o.disqualifiers}`, o.region && `Region: ${o.region}`, ...(o.citable_results ?? []).map((r) => `Result: ${r.text}`)].filter(Boolean).join(" · ").slice(0, 700),
  });
  const proofOk = ((proofRes.data ?? []) as { id: string; kind: string; title: string; detail: string | null; metric: string | null; source_url: string | null; file_path: string | null; workspace_id: string | null }[])
    .filter((p) => (!p.workspace_id || p.workspace_id === workspaceId) && (p.kind !== "testimonial" || p.source_url || p.file_path));
  for (const p of proofOk) items.push({ cid: cite("proof", p.id), kind: "proof", authority: "proof", section: p.kind, title: p.title, text: [p.detail, p.metric].filter(Boolean).join(" · ").slice(0, 400) });
  for (const c of chunks) items.push({ cid: cite("chunk", c.id), kind: "chunk", authority: "reference", title: c.title, text: c.text.slice(0, 900), score: c.score });

  const kept = trimToBudget(items, opts.budget ?? KNOWLEDGE_TOKEN_BUDGET);
  return {
    items: kept, prompt: renderKnowledgeBlock(kept), ids: usedKnowledgeIds(kept), facts,
    banned: bannedPhrases(facts), voice: voiceExamples(facts), doNotContact: doNotContactEntries(facts), empty: kept.length === 0,
  };
}

/** Library passages for company + this client only. Caller → knowledge_search (RLS); service → owner-filtered full-text. */
async function searchChunks(db: Db, asCaller: boolean, userId: string, workspaceId: string | null, query: string, limit: number) {
  if (limit <= 0 || !query.trim()) return [];
  let rows: { id: string; source_id: string; workspace_id: string | null; text: string; score: number }[] = [];
  if (asCaller) {
    const { data } = await db.rpc("knowledge_search", { _q: query.slice(0, 300), _workspace: workspaceId as string, _limit: limit });
    rows = ((data ?? []) as { id: string; source_id: string; workspace_id: string | null; chunk_text: string; score: number }[]).map((r) => ({ id: r.id, source_id: r.source_id, workspace_id: r.workspace_id, text: r.chunk_text, score: r.score }));
  } else {
    const words = keywords(query).filter((w) => /^[a-z0-9]+$/.test(w)).slice(0, 12);
    if (!words.length) return [];
    let q = db.from("knowledge_chunks").select("id,source_id,workspace_id,text,knowledge_sources!inner(status,deleted_at)").eq("user_id", userId)
      .eq("knowledge_sources.status", "ready").is("knowledge_sources.deleted_at", null).textSearch("tsv", words.join(" | "), { config: "english" }).limit(limit);
    q = workspaceId ? q.or(`workspace_id.is.null,workspace_id.eq.${workspaceId}`) : q.is("workspace_id", null);
    const { data } = await q;
    rows = ((data ?? []) as { id: string; source_id: string; workspace_id: string | null; text: string }[]).map((r) => ({ ...r, score: relevance(query, r.text) }));
  }
  rows = rows.filter((r) => !r.workspace_id || r.workspace_id === workspaceId).slice(0, limit);
  if (!rows.length) return [];
  const { data: srcs } = await db.from("knowledge_sources").select("id,title").eq("user_id", userId).in("id", [...new Set(rows.map((r) => r.source_id))]);
  const titles = new Map((srcs ?? []).map((s: { id: string; title: string }) => [s.id, s.title]));
  return rows.map((r) => ({ ...r, title: titles.get(r.source_id) ?? "Document" }));
}

/** Log which knowledge an output used (ids only) for "Used in N outputs this week". Never throws. */
export async function recordKnowledgeUse(userId: string, kind: "analysis" | "outreach" | "agent_message" | "agent_artifact" | "chat_reply" | "brief", outputId: string | null, ids: string[]) {
  const clean = usedKnowledgeIds(ids);
  if (!clean.length) return;
  try {
    const db = await adminDb();
    await db.from("knowledge_uses").insert(clean.map((citation) => ({ user_id: userId, citation, output_kind: kind, output_id: outputId })));
  } catch (e) { console.error("knowledge use log failed", e instanceof Error ? e.message : "unknown"); }
}
