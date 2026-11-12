/**
 * Knowledge K3 — team (workspace org) knowledge. Server-only.
 * Roles are always read through the CALLER's RLS client (workspace_role / workspace_access); writes then use the
 * service role with org/space ids taken from the database, never from client-supplied ownership.
 * owner/admin: create, edit, confirm, archive, publish. manager/member: read + suggest. guest: nothing.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { KNOWLEDGE_LIMITS, type KnowledgeSection } from "./knowledge";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Db = SupabaseClient<any>;
async function adminDb(): Promise<Db> { return (await import("@/integrations/supabase/client.server")).supabaseAdmin as Db; }

export type OrgRole = "owner" | "admin" | "manager" | "member" | "guest";
export class OrgKnowledgeError extends Error {}
export const canReadOrgKnowledge = (r: OrgRole | null) => r === "owner" || r === "admin" || r === "manager" || r === "member";
export const canManageOrgKnowledge = (r: OrgRole | null) => r === "owner" || r === "admin";

export async function orgRole(caller: Db, orgId: string): Promise<OrgRole | null> {
  const { data, error } = await caller.rpc("workspace_role", { _org: orgId });
  if (error) return null;
  return (data as OrgRole | null) ?? null;
}
export async function requireReader(caller: Db, orgId: string, spaceId: string | null) {
  const role = await orgRole(caller, orgId);
  if (!canReadOrgKnowledge(role)) throw new OrgKnowledgeError("Workspace not found.");
  if (spaceId) {
    const { data } = await caller.rpc("workspace_access", { _org: orgId, _space: spaceId });
    if (!data) throw new OrgKnowledgeError("Space not found.");
  }
  return role!;
}
export async function requireManager(caller: Db, orgId: string, spaceId: string | null) {
  const role = await requireReader(caller, orgId, spaceId);
  if (!canManageOrgKnowledge(role)) throw new OrgKnowledgeError("Only workspace owners and admins can change team knowledge.");
  return role;
}
async function rate(userId: string) {
  const { enforceRateLimit } = await import("./rate-limit.server");
  await enforceRateLimit(userId, "org_knowledge", "You can publish or suggest up to 60 items an hour. Try again later.");
}
/** Body-free activity entry (no fact text). */
export async function activity(orgId: string, spaceId: string | null, actor: string, detail: string) {
  await (await adminDb()).from("space_activity").insert({ org_id: orgId, space_id: spaceId, actor_id: actor, detail });
}
const now = () => new Date().toISOString();

// ------------------------------------------------------------------ publish (copies)

/** Copy a confirmed personal fact into the org. Later personal edits never change the copy. Idempotent per original. */
export async function publishFact(caller: Db, userId: string, i: { factId: string; orgId: string; spaceId: string | null }) {
  await requireManager(caller, i.orgId, i.spaceId);
  await rate(userId);
  const db = await adminDb();
  const { data: f } = await db.from("business_facts").select("id,section,label,value,quote").eq("id", i.factId).eq("user_id", userId).eq("status", "confirmed").maybeSingle();
  if (!f) throw new OrgKnowledgeError("Fact not found.");
  const { data: existing } = await db.from("business_facts").select("id").eq("org_id", i.orgId).eq("published_from", f.id).eq("status", "confirmed").maybeSingle();
  if (existing) return { id: existing.id as string, already: true };
  const { data: row, error } = await db.from("business_facts").insert({
    user_id: null, org_id: i.orgId, space_id: i.spaceId, section: f.section, label: f.label, value: f.value, quote: f.quote,
    source_kind: "manual", source_ref: "published from personal knowledge", status: "confirmed", confirmed_at: now(), checked_at: now(),
    published_from: f.id, created_by: userId, reviewed_by: userId,
  }).select("id").single();
  if (error || !row) throw new OrgKnowledgeError("Could not publish this fact.");
  await activity(i.orgId, i.spaceId, userId, "published a fact to team knowledge");
  return { id: row.id as string, already: false };
}

/** Copy a ready personal source (row, chunks and file) into the org at knowledge-files/org/{org}/{source}. */
export async function publishSource(caller: Db, userId: string, i: { sourceId: string; orgId: string; spaceId: string | null }) {
  await requireManager(caller, i.orgId, i.spaceId);
  await rate(userId);
  const db = await adminDb();
  const { data: s } = await db.from("knowledge_sources").select("id,kind,title,url,mime,bytes,chars,chunk_count,file_path,status").eq("id", i.sourceId).eq("user_id", userId).is("deleted_at", null).maybeSingle();
  if (!s || s.status !== "ready") throw new OrgKnowledgeError("Source not found or still processing.");
  const { data: existing } = await db.from("knowledge_sources").select("id").eq("org_id", i.orgId).eq("published_from", s.id).is("deleted_at", null).maybeSingle();
  if (existing) return { id: existing.id as string, already: true };
  const { data: row, error } = await db.from("knowledge_sources").insert({
    user_id: null, org_id: i.orgId, space_id: i.spaceId, kind: s.kind, title: s.title, url: s.url, mime: s.mime, bytes: s.bytes, chars: s.chars,
    chunk_count: 0, status: "processing", published_from: s.id, created_by: userId,
  }).select("id").single();
  if (error || !row) throw new OrgKnowledgeError("Could not publish this source.");
  const id = row.id as string;
  try {
    let copied = 0;
    for (let from = 0; ; from += 500) {
      const { data: chunks } = await db.from("knowledge_chunks").select("position,text").eq("source_id", s.id).eq("user_id", userId).order("position").range(from, from + 499);
      if (!chunks?.length) break;
      const { error: ce } = await db.from("knowledge_chunks").insert(chunks.map((c) => ({ source_id: id, user_id: null, org_id: i.orgId, space_id: i.spaceId, workspace_id: null, position: c.position, text: c.text })));
      if (ce) throw ce;
      copied += chunks.length;
      if (chunks.length < 500) break;
    }
    let filePath: string | null = null;
    if (s.file_path) {
      filePath = `org/${i.orgId}/${id}`;
      const { error: fe } = await db.storage.from("knowledge-files").copy(s.file_path, filePath);
      if (fe) throw fe;
    }
    await db.from("knowledge_sources").update({ status: "ready", chunk_count: copied, file_path: filePath }).eq("id", id);
  } catch {
    await db.from("knowledge_chunks").delete().eq("source_id", id);
    await db.from("knowledge_sources").delete().eq("id", id);
    throw new OrgKnowledgeError("Could not publish this source.");
  }
  await activity(i.orgId, i.spaceId, userId, "published a source to team knowledge");
  return { id, already: false };
}

// ------------------------------------------------------------------ owner/admin edits

export async function createOrgFact(caller: Db, userId: string, i: { orgId: string; spaceId: string | null; section: KnowledgeSection; label: string; value: string }) {
  await requireManager(caller, i.orgId, i.spaceId);
  const { data, error } = await (await adminDb()).from("business_facts").insert({
    user_id: null, org_id: i.orgId, space_id: i.spaceId, section: i.section, label: i.label, value: i.value, source_kind: "manual",
    status: "confirmed", confirmed_at: now(), checked_at: now(), created_by: userId, reviewed_by: userId,
  }).select("id").single();
  if (error || !data) throw new OrgKnowledgeError("Could not save this fact.");
  await activity(i.orgId, i.spaceId, userId, "added a team knowledge fact");
  return { id: data.id as string };
}

/** Load an org fact with the service role, then authorise against ITS org/space (never the client's claim). */
async function orgFact(id: string) {
  const { data } = await (await adminDb()).from("business_facts").select("id,org_id,space_id,section,label,value,status,revision,source_id,created_by").eq("id", id).not("org_id", "is", null).maybeSingle();
  if (!data) throw new OrgKnowledgeError("Fact not found.");
  return data as { id: string; org_id: string; space_id: string | null; section: string; label: string; value: string; status: string; revision: number; source_id: string | null; created_by: string | null };
}

/** Correction = new revision; the old row is superseded (history kept). */
export async function editOrgFact(caller: Db, userId: string, i: { id: string; label: string; value: string }) {
  const f = await orgFact(i.id);
  await requireManager(caller, f.org_id, f.space_id);
  if (f.status !== "confirmed") throw new OrgKnowledgeError("Only confirmed facts can be corrected.");
  const db = await adminDb();
  const { data, error } = await db.from("business_facts").insert({
    user_id: null, org_id: f.org_id, space_id: f.space_id, section: f.section, label: i.label, value: i.value, source_kind: "manual", source_id: f.source_id,
    status: "confirmed", confirmed_at: now(), checked_at: now(), revision: f.revision + 1, supersedes_id: f.id, created_by: userId, reviewed_by: userId,
  }).select("id").single();
  if (error || !data) throw new OrgKnowledgeError("Could not save the correction.");
  await db.from("business_facts").update({ status: "superseded" }).eq("id", f.id);
  await activity(f.org_id, f.space_id, userId, "corrected a team knowledge fact");
  return { id: data.id as string };
}

export async function archiveOrgFact(caller: Db, userId: string, id: string) {
  const f = await orgFact(id);
  await requireManager(caller, f.org_id, f.space_id);
  await (await adminDb()).from("business_facts").update({ status: "forgotten", forgotten_at: now() }).eq("id", f.id);
  await activity(f.org_id, f.space_id, userId, "archived a team knowledge fact");
  return { ok: true };
}

export async function removeOrgSource(caller: Db, userId: string, id: string) {
  const db = await adminDb();
  const { data: s } = await db.from("knowledge_sources").select("id,org_id,space_id,file_path").eq("id", id).not("org_id", "is", null).is("deleted_at", null).maybeSingle();
  if (!s) throw new OrgKnowledgeError("Source not found.");
  await requireManager(caller, s.org_id as string, s.space_id as string | null);
  if (s.file_path) await db.storage.from("knowledge-files").remove([s.file_path as string]);
  await db.from("knowledge_chunks").delete().eq("source_id", id);
  await db.from("knowledge_sources").update({ deleted_at: now(), file_path: null, chunk_count: 0 }).eq("id", id);
  await activity(s.org_id as string, s.space_id as string | null, userId, "removed a team knowledge source");
  return { ok: true };
}

// ------------------------------------------------------------------ suggestions

/** Managers and members suggest; the result is a PROPOSED org fact that only owners/admins can confirm. */
export async function suggestOrgFact(caller: Db, userId: string, i: { orgId: string; spaceId: string | null; section: KnowledgeSection; label: string; value: string }) {
  await requireReader(caller, i.orgId, i.spaceId);
  await rate(userId);
  const { data, error } = await (await adminDb()).from("business_facts").insert({
    user_id: null, org_id: i.orgId, space_id: i.spaceId, section: i.section, label: i.label, value: i.value, source_kind: "manual",
    source_ref: "suggested by a teammate", status: "proposed", created_by: userId,
  }).select("id").single();
  if (error || !data) throw new OrgKnowledgeError("Could not add the suggestion.");
  await activity(i.orgId, i.spaceId, userId, "suggested a team knowledge fact");
  return { id: data.id as string };
}

export async function reviewOrgSuggestion(caller: Db, userId: string, i: { id: string; decision: "approve" | "reject"; label?: string | undefined; value?: string | undefined }) {
  const f = await orgFact(i.id);
  await requireManager(caller, f.org_id, f.space_id);
  if (f.status !== "proposed") throw new OrgKnowledgeError("This suggestion was already reviewed.");
  const patch = i.decision === "approve"
    ? { status: "confirmed", confirmed_at: now(), checked_at: now(), reviewed_by: userId, ...(i.label ? { label: i.label } : {}), ...(i.value ? { value: i.value } : {}) }
    : { status: "dismissed", reviewed_by: userId };
  const { data, error } = await (await adminDb()).from("business_facts").update(patch).eq("id", f.id).eq("status", "proposed").select("id");
  if (error || !data?.length) throw new OrgKnowledgeError("This suggestion was already reviewed.");
  const edited = i.decision === "approve" && (i.label || i.value);
  await activity(f.org_id, f.space_id, userId, i.decision === "approve" ? (edited ? "edited and approved a team knowledge suggestion" : "approved a team knowledge suggestion") : "rejected a team knowledge suggestion");
  return { ok: true };
}

// ------------------------------------------------------------------ reads + ask (caller RLS)

/** A short, safe preview of a suggested source for the reviewer (first 300 characters, or the website addresses). */
export function pendingPreview(p: Record<string, unknown> | null): string | null {
  if (!p) return null;
  if (typeof p["text"] === "string") return (p["text"] as string).slice(0, 300);
  if (Array.isArray(p["urls"])) return (p["urls"] as unknown[]).filter((u) => typeof u === "string").slice(0, 10).join("\n");
  return null;
}

export async function loadOrgKnowledge(caller: Db, orgId: string, spaceId: string | null, userId?: string) {
  const role = await requireReader(caller, orgId, spaceId);
  let fq = caller.from("business_facts").select("id,section,label,value,space_id,status,created_by,published_from,source_id,quote,created_at,checked_at,revision")
    .eq("org_id", orgId).in("status", ["proposed", "confirmed"]).order("section").order("created_at").limit(2000);
  let sq = caller.from("knowledge_sources").select("id,space_id,kind,title,status,error,url,bytes,chars,chunk_count,file_path,published_from,created_by,pending,created_at")
    .eq("org_id", orgId).is("deleted_at", null).order("created_at", { ascending: false }).limit(500);
  // A space view shows org-wide items plus that one space.
  if (spaceId) { fq = fq.or(`space_id.is.null,space_id.eq.${spaceId}`); sq = sq.or(`space_id.is.null,space_id.eq.${spaceId}`); }
  const canManage = canManageOrgKnowledge(role);
  const [facts, sources, spaces, usage] = await Promise.all([
    fq, sq, caller.from("spaces").select("id,name,kind").eq("org_id", orgId).order("name"),
    canManage ? import("./org-sources.server").then((m) => m.orgLibraryUsage(orgId)) : Promise.resolve(null),
  ]);
  type SourceRow = { id: string; space_id: string | null; kind: string; title: string; status: string; error: string | null; url: string | null; bytes: number; chars: number; chunk_count: number; file_path: string | null; published_from: string | null; created_by: string | null; pending: Record<string, unknown> | null; created_at: string };
  return {
    role, canManage, usage,
    facts: (facts.data ?? []) as { id: string; section: string; label: string; value: string; space_id: string | null; status: string; created_by: string | null; published_from: string | null; source_id: string | null; quote: string | null; created_at: string; checked_at: string; revision: number }[],
    // Proposed sources: a short preview only (never the whole pasted text), and whether it came from the caller.
    sources: ((sources.data ?? []) as SourceRow[]).map(({ file_path, pending, created_by, ...s }) => ({
      ...s, has_file: Boolean(file_path), mine: Boolean(userId) && created_by === userId,
      preview: s.status === "proposed" ? pendingPreview(pending) : null,
    })),
    spaces: (spaces.data ?? []) as { id: string; name: string; kind: string }[],
  };
}

/** Org Ask material: confirmed org facts + org chunks for org-wide + one space, read entirely as the caller (RLS decides). */
export async function retrieveOrgKnowledge(caller: Db, orgId: string, spaceId: string | null, question: string) {
  await requireReader(caller, orgId, spaceId);
  const { rankFacts } = await import("./knowledge");
  let fq = caller.from("business_facts").select("id,section,label,value,space_id,source_id").eq("org_id", orgId).eq("status", "confirmed").is("forgotten_at", null).limit(300);
  fq = spaceId ? fq.or(`space_id.is.null,space_id.eq.${spaceId}`) : fq.is("space_id", null);
  const [{ data: facts }, { data: chunks }] = await Promise.all([
    fq, caller.rpc("knowledge_search_org", { _q: question.slice(0, 300), _org: orgId, _space: spaceId as string, _limit: KNOWLEDGE_LIMITS.topChunks }),
  ]);
  const scoped = ((facts ?? []) as { id: string; section: string; label: string; value: string; space_id: string | null; source_id: string | null }[]).filter((f) => !f.space_id || f.space_id === spaceId);
  const ranked = rankFacts(question, scoped, 12);
  const rows = ((chunks ?? []) as { id: string; source_id: string; space_id: string | null; chunk_text: string }[]).filter((c) => !c.space_id || c.space_id === spaceId).slice(0, KNOWLEDGE_LIMITS.topChunks);
  const titles = new Map<string, string>();
  if (rows.length) {
    const { data: srcs } = await caller.from("knowledge_sources").select("id,title").in("id", [...new Set(rows.map((r) => r.source_id))]);
    for (const s of (srcs ?? []) as { id: string; title: string }[]) titles.set(s.id, s.title);
  }
  type M = { n: number; kind: "fact" | "chunk"; id: string; title: string; text: string; source_id: string | null };
  const material: M[] = [];
  for (const f of ranked) material.push({ n: material.length + 1, kind: "fact", id: f.id, title: f.label, text: `${f.label}: ${f.value}`.slice(0, 1200), source_id: f.source_id ?? null });
  for (const c of rows) material.push({ n: material.length + 1, kind: "chunk", id: c.id, title: titles.get(c.source_id) ?? "Document", text: c.chunk_text, source_id: c.source_id });
  return material;
}

/** Non-guest orgs the caller belongs to (for the scope switcher and Publish). */
export async function myOrgs(caller: Db, userId: string) {
  const { data, error } = await caller.from("members").select("org_id,role,orgs!members_org_id_fkey(name)").eq("user_id", userId).neq("role", "guest").limit(50);
  if (error) throw new Error("Workspace membership is unavailable. Please try again.");
  return ((data ?? []) as unknown as { org_id: string; role: OrgRole; orgs: { name: string } | null }[]).map((m) => ({ id: m.org_id, name: m.orgs?.name ?? "Workspace", role: m.role, canManage: canManageOrgKnowledge(m.role) }));
}
