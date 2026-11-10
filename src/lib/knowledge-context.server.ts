/**
 * Knowledge K2: the single retrieval helper every AI feature uses. Server-only.
 * Scope is always the owner's company knowledge plus ONE client workspace — never another client's.
 * Reads go through the caller's RLS client when one is given (knowledge_search runs as the caller);
 * service callers (background agents) use owner-filtered service reads with the same scope.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  KNOWLEDGE_TOKEN_BUDGET, bannedPhrases, cite, doNotContactEntries, isAlwaysSection, mergeOrgFacts, personalOrgScope, relevance, renderKnowledgeBlock, trimToBudget,
  usedKnowledgeIds, voiceExamples, type KnowledgeItem, type KnowledgeTask,
} from "./knowledge-context";
import { keywords } from "./knowledge";
import type { Scope } from "./rover-scope";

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
  /** K3: "org" = workspace features (org + one space, never personal). Default personal (+ org when the user opted in). */
  mode?: "personal" | "org"; org?: { orgId: string; spaceId: string | null } | null;
  /** Agency A1: a client-account record gets org-wide + that client's knowledge, offers and proof — never personal, never another client's. */
  scope?: Scope;
}): Promise<KnowledgeContext> {
  const { userId, query } = opts;
  const caller = opts.db;
  const db = caller ?? (await adminDb());
  const client = opts.scope?.kind === "client" ? opts.scope : null;
  const orgOnly = opts.mode === "org" || Boolean(client);
  const workspaceId = orgOnly ? null : opts.workspaceId;
  // Which org (if any): explicit for workspace features; for personal features only with the opt-in + exactly one org.
  let org = client ? { orgId: client.orgId, spaceId: client.spaceId } : opts.org ?? null;
  if (!orgOnly && !org) {
    const svc = await adminDb();
    const [{ data: prof }, { data: mem }] = await Promise.all([
      svc.from("profiles").select("knowledge_use_org").eq("id", userId).maybeSingle(),
      svc.from("members").select("org_id,role").eq("user_id", userId).limit(20),
    ]);
    const orgId = personalOrgScope(Boolean((prof as { knowledge_use_org?: boolean } | null)?.knowledge_use_org), (mem ?? []) as { org_id: string; role: string }[]);
    org = orgId ? { orgId, spaceId: null } : null;
  }
  if (orgOnly && !org) return emptyContext();

  const scope = <T extends { or: (s: string) => T; is: (c: string, v: null) => T }>(q: T) => (workspaceId ? q.or(`workspace_id.is.null,workspace_id.eq.${workspaceId}`) : q.is("workspace_id", null));
  const none = Promise.resolve({ data: [] as never[] });
  const { loadOffersForProspect } = await import("./offers.server");
  const [factsRes, offers, proofRes, orgFactsRes] = await Promise.all([
    orgOnly ? none : scope(db.from("business_facts").select("id,section,label,value,workspace_id").eq("user_id", userId).eq("status", "confirmed").is("forgotten_at", null).limit(300)),
    client ? loadOffersForProspect(db, userId, null, client) : orgOnly ? Promise.resolve([]) : loadOffersForProspect(db, userId, workspaceId),
    client ? db.from("proof_items").select("id,kind,title,detail,metric,source_url,file_path,workspace_id").eq("org_id", client.orgId).eq("space_id", client.spaceId).limit(100)
      : orgOnly ? none : scope(db.from("proof_items").select("id,kind,title,detail,metric,source_url,file_path,workspace_id").eq("user_id", userId).is("org_id", null).limit(100)),
    org ? orgFactsQuery(db, org.orgId, org.spaceId) : none,
  ]);
  const personalFacts = ((factsRes.data ?? []) as KnowledgeContext["facts"]).filter((f) => !f.workspace_id || f.workspace_id === workspaceId);
  const orgFacts = mergeOrgFacts(personalFacts, ((orgFactsRes.data ?? []) as (KnowledgeContext["facts"][number] & { space_id: string | null })[])
    .filter((f) => !f.space_id || f.space_id === org?.spaceId).map((f) => ({ ...f, workspace_id: null })));
  const facts = [...personalFacts, ...orgFacts];
  const orgIds = new Set(orgFacts.map((f) => f.id));
  const max = Math.min(MAX_CHUNKS, opts.limit ?? MAX_CHUNKS);
  const [personalChunks, orgChunks] = await Promise.all([
    orgOnly ? Promise.resolve([]) : searchChunks(db, Boolean(caller), userId, workspaceId, query, max),
    org ? searchOrgChunks(db, Boolean(caller), org.orgId, org.spaceId, query, orgOnly ? max : Math.max(2, Math.floor(max / 2))) : Promise.resolve([]),
  ]);

  const items: KnowledgeItem[] = [];
  const ranked = facts.map((f) => ({ f, s: relevance(query, `${f.label} ${f.value}`) - (orgIds.has(f.id) && !orgOnly ? 0.25 : 0) }));
  const factItem = (f: KnowledgeContext["facts"][number], s: number, bonus: number): KnowledgeItem => ({ cid: cite("fact", f.id), kind: "fact", authority: "authoritative", section: f.section, title: f.label, text: String(f.value).slice(0, 600), score: s + bonus, ...(orgIds.has(f.id) ? { org: true } : {}) });
  for (const { f, s } of ranked.filter((r) => isAlwaysSection(r.f.section))) items.push(factItem(f, s, 1));
  for (const { f, s } of ranked.filter((r) => !isAlwaysSection(r.f.section)).sort((a, b) => b.s - a.s).slice(0, OTHER_FACTS)) items.push(factItem(f, s, 0));
  for (const o of offers) if (o.id) items.push({
    cid: cite("offer", o.id), kind: "offer", authority: "authoritative", title: o.service_name,
    text: [o.description, o.typical_pricing && `Price: ${o.typical_pricing}`, o.ideal_customer && `For: ${o.ideal_customer}`, o.disqualifiers && `Disqualifiers: ${o.disqualifiers}`, o.region && `Region: ${o.region}`, ...(o.citable_results ?? []).map((r) => `Result: ${r.text}`)].filter(Boolean).join(" · ").slice(0, 700),
  });
  const proofOk = ((proofRes.data ?? []) as { id: string; kind: string; title: string; detail: string | null; metric: string | null; source_url: string | null; file_path: string | null; workspace_id: string | null }[])
    .filter((p) => (!p.workspace_id || p.workspace_id === workspaceId) && (p.kind !== "testimonial" || p.source_url || p.file_path));
  for (const p of proofOk) items.push({ cid: cite("proof", p.id), kind: "proof", authority: "proof", section: p.kind, title: p.title, text: [p.detail, p.metric].filter(Boolean).join(" · ").slice(0, 400) });
  for (const c of personalChunks) items.push({ cid: cite("chunk", c.id), kind: "chunk", authority: "reference", title: c.title, text: c.text.slice(0, 900), score: c.score });
  for (const c of orgChunks) items.push({ cid: cite("chunk", c.id), kind: "chunk", authority: "reference", title: c.title, text: c.text.slice(0, 900), score: c.score - (orgOnly ? 0 : 0.25), org: true });

  const kept = trimToBudget(items, opts.budget ?? KNOWLEDGE_TOKEN_BUDGET);
  return {
    items: kept, prompt: renderKnowledgeBlock(kept), ids: usedKnowledgeIds(kept), facts,
    banned: bannedPhrases(facts), voice: voiceExamples(facts), doNotContact: doNotContactEntries(facts), empty: kept.length === 0,
  };
}

function emptyContext(): KnowledgeContext {
  return { items: [], prompt: "", ids: [], facts: [], banned: [], voice: [], doNotContact: [], empty: true };
}

/** Confirmed org facts: org-wide plus the one space. Caller reads are additionally filtered by RLS (role + space access). */
function orgFactsQuery(db: Db, orgId: string, spaceId: string | null) {
  const q = db.from("business_facts").select("id,section,label,value,space_id").eq("org_id", orgId).eq("status", "confirmed").is("forgotten_at", null).limit(300);
  return spaceId ? q.or(`space_id.is.null,space_id.eq.${spaceId}`) : q.is("space_id", null);
}

/** Org library passages. Caller → knowledge_search_org (SECURITY INVOKER, so RLS decides); service → org-filtered full-text. */
async function searchOrgChunks(db: Db, asCaller: boolean, orgId: string, spaceId: string | null, query: string, limit: number) {
  if (limit <= 0 || !query.trim()) return [];
  let rows: { id: string; source_id: string; space_id: string | null; text: string; score: number }[] = [];
  if (asCaller) {
    const { data } = await db.rpc("knowledge_search_org", { _q: query.slice(0, 300), _org: orgId, _space: spaceId as string, _limit: limit });
    rows = ((data ?? []) as { id: string; source_id: string; space_id: string | null; chunk_text: string; score: number }[]).map((r) => ({ id: r.id, source_id: r.source_id, space_id: r.space_id, text: r.chunk_text, score: r.score }));
  } else {
    const words = keywords(query).filter((w) => /^[a-z0-9]+$/.test(w)).slice(0, 12);
    if (!words.length) return [];
    let q = db.from("knowledge_chunks").select("id,source_id,space_id,text,knowledge_sources!inner(status,deleted_at)").eq("org_id", orgId)
      .eq("knowledge_sources.status", "ready").is("knowledge_sources.deleted_at", null).textSearch("tsv", words.join(" | "), { config: "english" }).limit(limit);
    q = spaceId ? q.or(`space_id.is.null,space_id.eq.${spaceId}`) : q.is("space_id", null);
    const { data } = await q;
    rows = ((data ?? []) as { id: string; source_id: string; space_id: string | null; text: string }[]).map((r) => ({ ...r, score: relevance(query, r.text) }));
  }
  rows = rows.filter((r) => !r.space_id || r.space_id === spaceId).slice(0, limit);
  if (!rows.length) return [];
  const { data: srcs } = await db.from("knowledge_sources").select("id,title").eq("org_id", orgId).in("id", [...new Set(rows.map((r) => r.source_id))]);
  const titles = new Map((srcs ?? []).map((s: { id: string; title: string }) => [s.id, s.title]));
  return rows.map((r) => ({ ...r, title: titles.get(r.source_id) ?? "Document" }));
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
export async function recordKnowledgeUse(userId: string, kind: "analysis" | "outreach" | "agent_message" | "agent_artifact" | "chat_reply" | "brief" | "task_comment", outputId: string | null, ids: string[]) {
  const clean = usedKnowledgeIds(ids);
  if (!clean.length) return;
  try {
    const db = await adminDb();
    await db.from("knowledge_uses").insert(clean.map((citation) => ({ user_id: userId, citation, output_kind: kind, output_id: outputId })));
  } catch (e) { console.error("knowledge use log failed", e instanceof Error ? e.message : "unknown"); }
}
