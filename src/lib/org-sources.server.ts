/**
 * Team library sources (server-only). Owners/admins add sources straight into the team Library; managers and
 * members suggest a source, which waits as `proposed` (nothing extracted, chunked or searchable) until an owner or
 * admin approves it. Roles are read through the CALLER's RLS client; writes use the service role with org/space ids
 * taken from the database row. Quotas count against the org (300 sources, 200 MB) through a locked service-only
 * function. Files live at knowledge-files/org/{org_id}/{source_id}. Reuses the K1 extraction/chunking/suggestion pipeline.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { KNOWLEDGE_LIMITS, checkUploadMeta, detectFileType, docPlainText, orgFilePath, orgSourceMode, sameSite } from "./knowledge";
import { checkPreviewUrl } from "./link-safety";
import { OrgKnowledgeError, activity, requireManager, requireReader } from "./org-knowledge.server";
import type { AiFn } from "./knowledge.server";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Db = SupabaseClient<any>;
type Kind = "upload" | "website" | "text" | "doc";
type CrawlFn = (urls: string[], pages: number) => Promise<{ pages: { url: string; title: string; text: string }[] }>;
/** Injectable for tests (no network fetch, no model call). */
export type OrgSourceDeps = { ai?: AiFn; crawl?: CrawlFn };
export type OrgAddResult =
  | { id: string; status: "ready"; chunks: number; suggestions: number; note: string | null }
  | { id: string | null; status: "failed"; error: string }
  | { id: string; status: "proposed" };

async function adminDb(): Promise<Db> { return (await import("@/integrations/supabase/client.server")).supabaseAdmin as Db; }
const now = () => new Date().toISOString();
const MB = (n: number) => `${Math.round(n / 1024 / 1024)} MB`;

async function sourceMode(caller: Db, orgId: string, spaceId: string | null) {
  const mode = orgSourceMode(await requireReader(caller, orgId, spaceId));
  if (!mode) throw new OrgKnowledgeError("Workspace not found.");
  return mode;
}
async function rate(userId: string) {
  const { enforceRateLimit } = await import("./rate-limit.server");
  await enforceRateLimit(userId, "knowledge_source", "You can add up to 20 sources an hour. Try again later.");
}

/** Atomic org quota check + insert. */
export async function reserveOrgSource(db: Db, i: { orgId: string; spaceId: string | null; actor: string; kind: Kind; title: string; bytes: number; url?: string | null; mime?: string | null; status: "processing" | "proposed"; pending?: Record<string, unknown> | null }) {
  const { data, error } = await db.rpc("knowledge_reserve_org_source", {
    _org: i.orgId, _space: i.spaceId as string, _actor: i.actor, _kind: i.kind, _title: i.title.slice(0, 200) || "Untitled", _bytes: i.bytes,
    _url: (i.url ?? null) as string, _mime: (i.mime ?? null) as string, _status: i.status, _pending: (i.pending ?? null) as never,
    _max_sources: KNOWLEDGE_LIMITS.orgMaxSources, _max_bytes: KNOWLEDGE_LIMITS.orgMaxTotalBytes,
  });
  if (error) {
    if (error.message.includes("source_quota")) throw new OrgKnowledgeError(`This workspace has reached ${KNOWLEDGE_LIMITS.orgMaxSources} team sources. Remove one to add more.`);
    if (error.message.includes("storage_quota")) throw new OrgKnowledgeError(`This workspace has reached ${MB(KNOWLEDGE_LIMITS.orgMaxTotalBytes)} of team library storage.`);
    if (error.message.includes("space_not_found")) throw new OrgKnowledgeError("Space not found.");
    throw new OrgKnowledgeError("Could not add this source.");
  }
  return data as string;
}

/** Re-check the org's storage total with a source's real size (e.g. after a crawl or the actual upload). */
async function fitsOrgStorage(db: Db, orgId: string, sourceId: string, bytes: number) {
  const { data: rows } = await db.from("knowledge_sources").select("bytes").eq("org_id", orgId).is("deleted_at", null).neq("id", sourceId);
  return (rows ?? []).reduce((n, r) => n + Number(r.bytes), 0) + bytes <= KNOWLEDGE_LIMITS.orgMaxTotalBytes;
}

type Row = { id: string; org_id: string; space_id: string | null; kind: Kind; title: string; url: string | null; file_path: string | null; bytes: number; status: string; created_by: string | null; pending: Record<string, unknown> | null };
async function loadRow(db: Db, id: string): Promise<Row> {
  const { data } = await db.from("knowledge_sources").select("id,org_id,space_id,kind,title,url,file_path,bytes,status,created_by,pending").eq("id", id).not("org_id", "is", null).is("deleted_at", null).maybeSingle();
  if (!data) throw new OrgKnowledgeError("Source not found.");
  return data as Row;
}

/** Store text + chunks for a team source, then propose team facts (owners/admins review them). AI trouble never fails the source. */
async function processText(db: Db, row: Row, raw: string, deps: OrgSourceDeps): Promise<OrgAddResult> {
  const { storeSourceText, extractSuggestions, failSource, KnowledgeError } = await import("./knowledge.server");
  const source = { id: row.id, user_id: null, org_id: row.org_id, space_id: row.space_id, workspace_id: null, kind: row.kind, title: row.title, url: row.url };
  let stored: { text: string; chunks: number };
  try { stored = await storeSourceText(db, source, raw); }
  catch (e) {
    const msg = e instanceof KnowledgeError ? e.message : "Processing failed.";
    await failSource(db, source, msg);
    return { id: row.id, status: "failed", error: msg };
  }
  const { AiError } = await import("./ai.server");
  const ai: AiFn = deps.ai ?? (async (o) => (await import("./ai-responses.server")).responsesObject(o as never));
  try {
    const r = await extractSuggestions(db, source, stored.text, ai);
    return { id: row.id, status: "ready", chunks: stored.chunks, suggestions: r.count, note: null };
  } catch (e) {
    const note = e instanceof AiError && e.code === "credits" ? "AI credits are exhausted, so no suggestions were made. The source is searchable."
      : e instanceof AiError && e.code === "rate_limit" ? "The AI service is busy, so no suggestions were made yet. The source is searchable."
      : "Suggestions couldn't be made right now. The source is searchable.";
    return { id: row.id, status: "ready", chunks: stored.chunks, suggestions: 0, note };
  }
}

async function failRow(db: Db, row: Row, msg: string): Promise<OrgAddResult> {
  const { failSource } = await import("./knowledge.server");
  if (row.file_path) {
    await db.storage.from("knowledge-files").remove([row.file_path]);
    await db.from("knowledge_sources").update({ file_path: null, bytes: 0 }).eq("id", row.id);
  }
  await failSource(db, { id: row.id, user_id: null, org_id: row.org_id }, msg);
  return { id: row.id, status: "failed", error: msg };
}

/** Download, check type/size/quota with the real bytes. Returns the bytes, or a failure (file removed). */
async function checkUpload(db: Db, row: Row): Promise<{ ok: true; bytes: Uint8Array; kind: Extract<ReturnType<typeof detectFileType>, { ok: true }> } | { ok: false; result: OrgAddResult }> {
  if (!row.file_path) return { ok: false, result: await failRow(db, row, "The upload didn't arrive. Try again.") };
  const { data: blob } = await db.storage.from("knowledge-files").download(row.file_path);
  if (!blob) return { ok: false, result: await failRow(db, row, "The upload didn't arrive. Try again.") };
  if (blob.size > KNOWLEDGE_LIMITS.maxFileBytes) return { ok: false, result: await failRow(db, row, "Files can be up to 10 MB.") };
  const bytes = new Uint8Array(await blob.arrayBuffer());
  const type = detectFileType(row.title, bytes);
  if (!type.ok) return { ok: false, result: await failRow(db, row, type.reason) };
  if (bytes.byteLength !== Number(row.bytes)) {
    if (!(await fitsOrgStorage(db, row.org_id, row.id, bytes.byteLength))) return { ok: false, result: await failRow(db, row, `This workspace has reached ${MB(KNOWLEDGE_LIMITS.orgMaxTotalBytes)} of team library storage.`) };
    await db.from("knowledge_sources").update({ bytes: bytes.byteLength }).eq("id", row.id);
  }
  await db.from("knowledge_sources").update({ mime: type.mime }).eq("id", row.id);
  return { ok: true, bytes, kind: type };
}

async function processUpload(db: Db, row: Row, deps: OrgSourceDeps): Promise<OrgAddResult> {
  const checked = await checkUpload(db, row);
  if (!checked.ok) return checked.result;
  const { extractFileText, KnowledgeError } = await import("./knowledge.server");
  let text: string;
  try { text = await extractFileText(checked.kind.kind, checked.bytes); }
  catch (e) {
    const msg = e instanceof KnowledgeError ? e.message : "This file could not be read.";
    const { failSource } = await import("./knowledge.server");
    await failSource(db, { id: row.id, user_id: null, org_id: row.org_id }, msg);
    return { id: row.id, status: "failed", error: msg };
  }
  return processText(db, row, text, deps);
}

function normaliseUrls(urls: string[]) {
  const list = urls.map((u) => (/^https?:\/\//i.test(u) ? u : `https://${u}`)).slice(0, KNOWLEDGE_LIMITS.maxPages);
  for (const u of list) if (!checkPreviewUrl(u).ok) throw new OrgKnowledgeError("Only public http(s) website addresses on standard ports can be added.");
  if (list.some((u) => !sameSite(u, list[0]!))) throw new OrgKnowledgeError("All pages must be on the same website as the first address.");
  return list;
}

async function crawlInto(db: Db, row: Row, urls: string[], pages: number, deps: OrgSourceDeps): Promise<OrgAddResult> {
  const crawl: CrawlFn = deps.crawl ?? (async (u, p) => (await import("./knowledge.server")).crawlSite(u, p));
  const { pages: got } = await crawl(urls, pages);
  if (!got.length) return failRow(db, row, "We couldn't read that website. It may block automated access or not be a public page.");
  const text = got.map((p) => `Page: ${p.title || p.url}\n${p.text}`).join("\n\n");
  const bytes = new TextEncoder().encode(text).byteLength;
  if (!(await fitsOrgStorage(db, row.org_id, row.id, bytes))) return failRow(db, row, `This workspace has reached ${MB(KNOWLEDGE_LIMITS.orgMaxTotalBytes)} of team library storage.`);
  const host = new URL(got[0]!.url).hostname.replace(/^www\./, "");
  const title = `${host} (${got.length} page${got.length === 1 ? "" : "s"})`;
  await db.from("knowledge_sources").update({ title, url: got[0]!.url, bytes, mime: "text/html" }).eq("id", row.id);
  return processText(db, { ...row, title, url: got[0]!.url }, text, deps);
}

// ------------------------------------------------------------------ add or suggest

export async function addOrgText(caller: Db, userId: string, i: { orgId: string; spaceId: string | null; title: string; text: string }, deps: OrgSourceDeps = {}): Promise<OrgAddResult> {
  const mode = await sourceMode(caller, i.orgId, i.spaceId);
  await rate(userId);
  const db = await adminDb();
  const bytes = new TextEncoder().encode(i.text).byteLength;
  if (mode === "suggest") {
    const id = await reserveOrgSource(db, { orgId: i.orgId, spaceId: i.spaceId, actor: userId, kind: "text", title: i.title, bytes, mime: "text/plain", status: "proposed", pending: { text: i.text } });
    await activity(i.orgId, i.spaceId, userId, "suggested a team knowledge source");
    return { id, status: "proposed" };
  }
  const id = await reserveOrgSource(db, { orgId: i.orgId, spaceId: i.spaceId, actor: userId, kind: "text", title: i.title, bytes, mime: "text/plain", status: "processing" });
  await activity(i.orgId, i.spaceId, userId, "added a team knowledge source");
  return processText(db, await loadRow(db, id), i.text, deps);
}

export async function addOrgWebsite(caller: Db, userId: string, i: { orgId: string; spaceId: string | null; urls: string[]; pages: number }, deps: OrgSourceDeps = {}): Promise<OrgAddResult> {
  const urls = normaliseUrls(i.urls);
  const pages = Math.max(1, Math.min(KNOWLEDGE_LIMITS.maxPages, i.pages));
  const mode = await sourceMode(caller, i.orgId, i.spaceId);
  await rate(userId);
  const db = await adminDb();
  const host = new URL(urls[0]!).hostname.replace(/^www\./, "");
  if (mode === "suggest") {
    // Nothing is fetched until an owner or admin approves.
    const id = await reserveOrgSource(db, { orgId: i.orgId, spaceId: i.spaceId, actor: userId, kind: "website", title: `${host} (up to ${pages} page${pages === 1 ? "" : "s"})`, bytes: 0, url: urls[0]!, mime: "text/html", status: "proposed", pending: { urls, pages } });
    await activity(i.orgId, i.spaceId, userId, "suggested a team knowledge source");
    return { id, status: "proposed" };
  }
  const id = await reserveOrgSource(db, { orgId: i.orgId, spaceId: i.spaceId, actor: userId, kind: "website", title: host, bytes: 0, url: urls[0]!, mime: "text/html", status: "processing" });
  await activity(i.orgId, i.spaceId, userId, "added a team knowledge source");
  return crawlInto(db, await loadRow(db, id), urls, pages, deps);
}

/** A snapshot of a workspace Doc the caller can read (their RLS decides), with a link back to the doc. */
export async function addOrgDoc(caller: Db, userId: string, i: { orgId: string; spaceId: string | null; docId: string }, deps: OrgSourceDeps = {}): Promise<OrgAddResult> {
  const mode = await sourceMode(caller, i.orgId, i.spaceId);
  const { data: doc } = await caller.from("space_docs").select("id,org_id,space_id,title,body_json").eq("id", i.docId).eq("org_id", i.orgId).is("archived_at", null).maybeSingle();
  if (!doc) throw new OrgKnowledgeError("Doc not found.");
  await rate(userId);
  const db = await adminDb();
  const text = `${doc.title}\n\n${docPlainText(doc.body_json)}`;
  const link = `/workspace?org=${doc.org_id}&space=${doc.space_id}&tab=docs&doc=${doc.id}`;
  const base = { orgId: i.orgId, spaceId: i.spaceId, actor: userId, kind: "doc" as const, title: doc.title || "Untitled doc", bytes: new TextEncoder().encode(text).byteLength, url: link, mime: "text/plain" };
  if (mode === "suggest") {
    const id = await reserveOrgSource(db, { ...base, status: "proposed", pending: { text } });
    await activity(i.orgId, i.spaceId, userId, "suggested a team knowledge source");
    return { id, status: "proposed" };
  }
  const id = await reserveOrgSource(db, { ...base, status: "processing" });
  await activity(i.orgId, i.spaceId, userId, "added a team knowledge source");
  return processText(db, await loadRow(db, id), text, deps);
}

/** Step 1 of an upload: reserve (org quota) and hand back a one-time signed upload ticket for org/{org}/{id}. */
export async function startOrgUpload(caller: Db, userId: string, i: { orgId: string; spaceId: string | null; name: string; size: number }) {
  const meta = checkUploadMeta(i.name, i.size);
  if (!meta.ok) throw new OrgKnowledgeError(meta.reason);
  const mode = await sourceMode(caller, i.orgId, i.spaceId);
  await rate(userId);
  const db = await adminDb();
  const id = await reserveOrgSource(db, { orgId: i.orgId, spaceId: i.spaceId, actor: userId, kind: "upload", title: i.name, bytes: i.size, status: mode === "add" ? "processing" : "proposed", pending: mode === "add" ? null : { uploaded: false } });
  const path = orgFilePath(i.orgId, id);
  await db.from("knowledge_sources").update({ file_path: path }).eq("id", id);
  const { data: signed, error } = await db.storage.from("knowledge-files").createSignedUploadUrl(path);
  if (error || !signed) { await db.from("knowledge_sources").update({ deleted_at: now() }).eq("id", id); throw new OrgKnowledgeError("Could not start the upload."); }
  return { id, path, token: signed.token, mode };
}

/** Step 2: owners/admins → process now. Members → only check the file arrived and is an allowed type; it stays proposed. */
export async function finishOrgUpload(caller: Db, userId: string, id: string, deps: OrgSourceDeps = {}): Promise<OrgAddResult> {
  const db = await adminDb();
  const row = await loadRow(db, id);
  if (row.kind !== "upload" || row.created_by !== userId) throw new OrgKnowledgeError("Upload not found.");
  const mode = await sourceMode(caller, row.org_id, row.space_id);
  if (row.status === "processing") {
    if (mode !== "add") throw new OrgKnowledgeError("Only workspace owners and admins can add team sources.");
    await activity(row.org_id, row.space_id, userId, "added a team knowledge source");
    return processUpload(db, row, deps);
  }
  if (row.status !== "proposed" || row.pending?.["uploaded"] !== false) throw new OrgKnowledgeError("This file was already submitted.");
  const checked = await checkUpload(db, row);
  if (!checked.ok) {
    await db.from("knowledge_sources").update({ status: "rejected", deleted_at: now(), pending: null }).eq("id", row.id);
    return checked.result;
  }
  await db.from("knowledge_sources").update({ pending: { uploaded: true } }).eq("id", row.id).eq("status", "proposed");
  await activity(row.org_id, row.space_id, userId, "suggested a team knowledge source");
  return { id: row.id, status: "proposed" };
}

// ------------------------------------------------------------------ review (owners/admins)

export async function reviewOrgSource(caller: Db, userId: string, i: { id: string; decision: "approve" | "reject" }, deps: OrgSourceDeps = {}): Promise<OrgAddResult | { id: string; status: "rejected" }> {
  const db = await adminDb();
  const row = await loadRow(db, i.id);
  await requireManager(caller, row.org_id, row.space_id);
  if (row.status !== "proposed") throw new OrgKnowledgeError("This suggestion was already reviewed.");
  if (i.decision === "reject") {
    const { data } = await db.from("knowledge_sources").update({ status: "rejected", deleted_at: now(), pending: null, reviewed_by: userId, file_path: null }).eq("id", row.id).eq("status", "proposed").select("id");
    if (!data?.length) throw new OrgKnowledgeError("This suggestion was already reviewed.");
    if (row.file_path) await db.storage.from("knowledge-files").remove([row.file_path]);
    await activity(row.org_id, row.space_id, userId, "rejected a suggested team knowledge source");
    return { id: row.id, status: "rejected" };
  }
  if (row.kind === "upload" && row.pending?.["uploaded"] !== true) throw new OrgKnowledgeError("The file for this suggestion hasn't finished uploading.");
  // Atomic claim: only one reviewer can move it out of proposed.
  const { data: claimed } = await db.from("knowledge_sources").update({ status: "processing", reviewed_by: userId }).eq("id", row.id).eq("status", "proposed").select("id");
  if (!claimed?.length) throw new OrgKnowledgeError("This suggestion was already reviewed.");
  await activity(row.org_id, row.space_id, userId, "approved a suggested team knowledge source");
  const live = { ...row, status: "processing" };
  if (row.kind === "upload") return processUpload(db, live, deps);
  if (row.kind === "website") {
    const urls = Array.isArray(row.pending?.["urls"]) ? (row.pending!["urls"] as unknown[]).filter((u): u is string => typeof u === "string") : [];
    if (!urls.length) return failRow(db, live, "This suggestion has no website address.");
    return crawlInto(db, live, normaliseUrls(urls), Number(row.pending?.["pages"] ?? 1) || 1, deps);
  }
  const text = typeof row.pending?.["text"] === "string" ? (row.pending["text"] as string) : "";
  return processText(db, live, text, deps);
}

/** Org library usage for owners/admins (service read; quotas are org-wide so RLS-filtered counts would undercount). */
export async function orgLibraryUsage(orgId: string) {
  const { data } = await (await adminDb()).from("knowledge_sources").select("bytes").eq("org_id", orgId).is("deleted_at", null).limit(1000);
  const rows = data ?? [];
  return { sources: rows.length, bytes: rows.reduce((n, r) => n + Number(r.bytes), 0), maxSources: KNOWLEDGE_LIMITS.orgMaxSources, maxBytes: KNOWLEDGE_LIMITS.orgMaxTotalBytes };
}
