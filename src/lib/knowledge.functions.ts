import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { KNOWLEDGE_LIMITS, KNOWLEDGE_SECTIONS, checkUploadMeta, detectFileType, docPlainText } from "./knowledge";
import { checkPreviewUrl } from "./link-safety";

const uuid = z.string().uuid();
const scope = uuid.nullable().optional();

async function adminDb() {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  return supabaseAdmin;
}
// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function assertWorkspace(supabase: { from: (t: string) => any }, userId: string, ws?: string | null) {
  if (!ws) return;
  const { data } = await supabase.from("client_workspaces").select("id").eq("id", ws).eq("user_id", userId).maybeSingle();
  if (!data) throw new Error("Client workspace not found.");
}
async function limit(userId: string, action: "knowledge_source" | "knowledge_ask" | "write") {
  const { enforceRateLimit } = await import("./rate-limit.server");
  await enforceRateLimit(userId, action, action === "knowledge_source" ? "You can add up to 20 sources an hour. Try again later." : action === "knowledge_ask" ? "You can ask up to 30 questions an hour. Try again later." : undefined);
}

/** Atomic quota check + insert (100 sources, 50 MB per user) through a service-only function. */
async function reserve(userId: string, s: { kind: "upload" | "website" | "text" | "doc"; title: string; workspace_id?: string | null | undefined; bytes: number; url?: string | null; mime?: string | null }) {
  const db = await adminDb();
  const { data, error } = await db.rpc("knowledge_reserve_source", {
    _user: userId, _kind: s.kind, _title: s.title.slice(0, 200) || "Untitled", _workspace: (s.workspace_id ?? null) as string, _bytes: s.bytes,
    _url: (s.url ?? null) as string, _mime: (s.mime ?? null) as string, _max_sources: KNOWLEDGE_LIMITS.maxSources, _max_bytes: KNOWLEDGE_LIMITS.maxTotalBytes,
  });
  if (error) {
    if (error.message.includes("source_quota")) throw new Error("You've reached 100 sources. Delete one to add more.");
    if (error.message.includes("storage_quota")) throw new Error("You've reached 50 MB of library storage. Delete a source to add more.");
    if (error.message.includes("workspace_not_found")) throw new Error("Client workspace not found.");
    throw new Error("Could not add this source.");
  }
  return data as string;
}

type Kind = "upload" | "website" | "text" | "doc";
type ProcessResult = { status: "ready"; chunks: number; suggestions: number; note: string | null } | { status: "failed"; error: string };

/** Store text + chunks, then propose facts. AI trouble never fails the source; the library still works. */
async function finish(userId: string, sourceId: string, raw: string): Promise<ProcessResult> {
  const db = await adminDb();
  const { storeSourceText, extractSuggestions, failSource, KnowledgeError } = await import("./knowledge.server");
  const { data: found } = await db.from("knowledge_sources").select("id,user_id,workspace_id,kind,title,url").eq("id", sourceId).eq("user_id", userId).maybeSingle();
  if (!found) return { status: "failed", error: "Source not found." };
  const source = { ...found, user_id: userId };
  let stored: { text: string; chunks: number };
  try { stored = await storeSourceText(db, { ...source, kind: source.kind as Kind }, raw); }
  catch (e) {
    const msg = e instanceof KnowledgeError ? e.message : "Processing failed.";
    await failSource(db, source, msg);
    return { status: "failed", error: msg };
  }
  const { AiError } = await import("./ai.server");
  const { responsesObject } = await import("./ai-responses.server");
  try {
    const r = await extractSuggestions(db, { ...source, kind: source.kind as Kind }, stored.text, (o) => responsesObject(o as never));
    return { status: "ready", chunks: stored.chunks, suggestions: r.count, note: null };
  } catch (e) {
    const note = e instanceof AiError && e.code === "credits" ? "AI credits are exhausted, so no suggestions were made. The source is searchable."
      : e instanceof AiError && e.code === "rate_limit" ? "The AI service is busy, so no suggestions were made yet. The source is searchable."
      : "Suggestions couldn't be made right now. The source is searchable.";
    return { status: "ready", chunks: stored.chunks, suggestions: 0, note };
  }
}

// ------------------------------------------------------------------ reads

export const getKnowledge = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { supabase, userId } = context;
    const weekAgo = new Date(Date.now() - 7 * 86_400_000).toISOString();
    const [facts, ws, prof, svc, offers, proof, sources, usesRes] = await Promise.all([
      supabase.from("business_facts").select("id,section,label,value,workspace_id,source_kind,source_ref,source_id,quote,status,revision,checked_at,created_at").eq("user_id", userId).in("status", ["proposed", "confirmed"]).order("section").order("created_at").limit(2000),
      supabase.from("client_workspaces").select("id,name,moved_at").eq("user_id", userId).order("name"),
      supabase.from("profiles").select("agency_name,website,agency_description,target_markets,target_industries,outreach_tone").eq("id", userId).maybeSingle(),
      supabase.from("user_services").select("service_name,typical_pricing").eq("user_id", userId),
      supabase.from("offers").select("id,title,status,workspace_id,fields").eq("user_id", userId).is("org_id", null).eq("is_current", true).limit(500),
      supabase.from("proof_items").select("id", { count: "exact", head: true }).eq("user_id", userId).is("org_id", null),
      supabase.from("knowledge_sources").select("id,workspace_id,kind,title,status,error,url,mime,bytes,chars,chunk_count,suggestion_count,file_path,created_at,deleted_at").eq("user_id", userId).order("created_at", { ascending: false }).limit(500),
      supabase.from("knowledge_uses").select("citation,output_id,output_kind").eq("user_id", userId).gte("created_at", weekAgo).limit(5000),
    ]);
    // "Used in N outputs this week": distinct outputs per fact, and per source (via its chunks).
    const useSets = new Map<string, Set<string>>();
    const chunkIds = new Set<string>();
    for (const u of usesRes.data ?? []) {
      const key = u.citation;
      if (key.startsWith("chunk:")) chunkIds.add(key.slice(6));
      (useSets.get(key) ?? useSets.set(key, new Set()).get(key)!).add(`${u.output_kind}:${u.output_id ?? Math.random()}`);
    }
    if (chunkIds.size) {
      const { data: ch } = await supabase.from("knowledge_chunks").select("id,source_id").in("id", [...chunkIds].slice(0, 500));
      for (const c of ch ?? []) {
        const outs = useSets.get(`chunk:${c.id}`);
        if (!outs) continue;
        const k = `source:${c.source_id}`;
        const set = useSets.get(k) ?? useSets.set(k, new Set()).get(k)!;
        outs.forEach((o) => set.add(o));
      }
    }
    const usedThisWeek = Object.fromEntries([...useSets].filter(([k]) => k.startsWith("fact:") || k.startsWith("source:")).map(([k, v]) => [k, v.size]));
    const all = sources.data ?? [];
    const active = all.filter((s) => !s.deleted_at);
    return {
      facts: facts.data ?? [],
      workspaces: ws.data ?? [],
      profile: prof.data,
      services: svc.data ?? [],
      offers: (offers.data ?? []).map((o) => {
        const f = (o.fields ?? {}) as Record<string, unknown>;
        const str = (k: string) => (typeof f[k] === "string" ? (f[k] as string) : undefined);
        const results = Array.isArray(f["results"]) ? (f["results"] as unknown[]).slice(0, 20).map((r) => (typeof r === "string" ? r : JSON.stringify(r))) : [];
        return { id: o.id, title: o.title, status: o.status, workspace_id: o.workspace_id, fields: { price_range: str("price_range"), target_icp: str("target_icp"), disqualifiers: str("disqualifiers"), tone: str("tone"), results } };
      }),
      proofCount: proof.count ?? 0,
      sources: active.map(({ file_path, ...s }) => ({ ...s, has_file: Boolean(file_path) })),
      removedSources: all.filter((s) => s.deleted_at).map((s) => ({ id: s.id, title: s.title })),
      usedThisWeek,
      usage: { sources: active.length, bytes: active.reduce((n, s) => n + Number(s.bytes ?? 0), 0), maxSources: KNOWLEDGE_LIMITS.maxSources, maxBytes: KNOWLEDGE_LIMITS.maxTotalBytes },
    };
  });

/** Workspace docs the caller can read through RLS (doc_access), for "Import a workspace Doc". */
export const listImportableDocs = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { data } = await context.supabase.from("space_docs").select("id,title,org_id,space_id,updated_at").is("archived_at", null).order("updated_at", { ascending: false }).limit(100);
    return data ?? [];
  });

export const getSourceFileUrl = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { id: string }) => z.object({ id: uuid }).parse(d))
  .handler(async ({ data, context }) => {
    const { data: src } = await context.supabase.from("knowledge_sources").select("file_path,title").eq("id", data.id).eq("user_id", context.userId).is("deleted_at", null).maybeSingle();
    if (!src?.file_path) throw new Error("No file for this source.");
    const { data: signed, error } = await context.supabase.storage.from("knowledge-files").createSignedUrl(src.file_path, KNOWLEDGE_LIMITS.signedUrlSeconds, { download: src.title });
    if (error || !signed) throw new Error("Could not open this file.");
    return { url: signed.signedUrl };
  });

// ------------------------------------------------------------------ add sources

export const startKnowledgeUpload = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { name: string; size: number; workspace_id?: string | null }) => z.object({ name: z.string().trim().min(1).max(200), size: z.number().int(), workspace_id: scope }).parse(d))
  .handler(async ({ data, context }) => {
    const meta = checkUploadMeta(data.name, data.size);
    if (!meta.ok) throw new Error(meta.reason);
    await assertWorkspace(context.supabase, context.userId, data.workspace_id);
    await limit(context.userId, "knowledge_source");
    const id = await reserve(context.userId, { kind: "upload", title: data.name, workspace_id: data.workspace_id, bytes: data.size });
    const path = `${context.userId}/${id}/file`;
    const db = await adminDb();
    await db.from("knowledge_sources").update({ file_path: path }).eq("id", id).eq("user_id", context.userId);
    const { data: signed, error } = await db.storage.from("knowledge-files").createSignedUploadUrl(path);
    if (error || !signed) { await db.from("knowledge_sources").update({ deleted_at: new Date().toISOString() }).eq("id", id); throw new Error("Could not start the upload."); }
    return { id, path, token: signed.token };
  });

export const processKnowledgeUpload = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { id: string }) => z.object({ id: uuid }).parse(d))
  .handler(async ({ data, context }): Promise<ProcessResult> => {
    const db = await adminDb();
    const { failSource, extractFileText, KnowledgeError } = await import("./knowledge.server");
    const { data: found } = await db.from("knowledge_sources").select("id,user_id,title,file_path,bytes,status,kind").eq("id", data.id).eq("user_id", context.userId).eq("kind", "upload").is("deleted_at", null).maybeSingle();
    if (!found?.file_path) throw new Error("Upload not found.");
    const src = { ...found, user_id: context.userId };
    if (src.status !== "processing") throw new Error("This file was already processed.");
    const fail = async (msg: string) => {
      await db.storage.from("knowledge-files").remove([src.file_path!]);
      await db.from("knowledge_sources").update({ file_path: null, bytes: 0 }).eq("id", src.id);
      await failSource(db, src, msg);
      return { status: "failed" as const, error: msg };
    };
    const { data: blob } = await db.storage.from("knowledge-files").download(found.file_path);
    if (!blob) return fail("The upload didn't arrive. Try again.");
    if (blob.size > KNOWLEDGE_LIMITS.maxFileBytes) return fail("Files can be up to 10 MB.");
    const bytes = new Uint8Array(await blob.arrayBuffer());
    const type = detectFileType(src.title, bytes);
    if (!type.ok) return fail(type.reason);
    if (bytes.byteLength !== Number(src.bytes)) {
      // Re-check the 50 MB total with the real size (the reservation used the size the browser reported).
      const { data: rows } = await db.from("knowledge_sources").select("bytes").eq("user_id", context.userId).is("deleted_at", null).neq("id", src.id);
      const others = (rows ?? []).reduce((n, r) => n + Number(r.bytes), 0);
      if (others + bytes.byteLength > KNOWLEDGE_LIMITS.maxTotalBytes) return fail("You've reached 50 MB of library storage.");
      await db.from("knowledge_sources").update({ bytes: bytes.byteLength }).eq("id", src.id);
    }
    await db.from("knowledge_sources").update({ mime: type.mime }).eq("id", src.id);
    let text: string;
    try { text = await extractFileText(type.kind, bytes); }
    catch (e) { await failSource(db, src, e instanceof KnowledgeError ? e.message : "This file could not be read."); return { status: "failed", error: e instanceof KnowledgeError ? e.message : "This file could not be read." }; }
    return finish(context.userId, src.id, text);
  });

export const addKnowledgeText = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { title: string; text: string; workspace_id?: string | null }) => z.object({ title: z.string().trim().min(1).max(200), text: z.string().trim().min(20, "Paste at least 20 characters.").max(KNOWLEDGE_LIMITS.maxPasteChars, "Pasted text can be up to 50,000 characters."), workspace_id: scope }).parse(d))
  .handler(async ({ data, context }) => {
    await assertWorkspace(context.supabase, context.userId, data.workspace_id);
    await limit(context.userId, "knowledge_source");
    const id = await reserve(context.userId, { kind: "text", title: data.title, workspace_id: data.workspace_id, bytes: new TextEncoder().encode(data.text).byteLength, mime: "text/plain" });
    return { id, ...(await finish(context.userId, id, data.text)) };
  });

export const addKnowledgeWebsite = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { urls: string[]; pages: number; workspace_id?: string | null }) => z.object({ urls: z.array(z.string().trim().min(4).max(2048)).min(1).max(KNOWLEDGE_LIMITS.maxPages), pages: z.number().int().min(1).max(KNOWLEDGE_LIMITS.maxPages), workspace_id: scope }).parse(d))
  .handler(async ({ data, context }) => {
    const urls = data.urls.map((u) => (/^https?:\/\//i.test(u) ? u : `https://${u}`));
    for (const u of urls) if (!checkPreviewUrl(u).ok) throw new Error("Only public http(s) website addresses on standard ports can be added.");
    const { sameSite } = await import("./knowledge");
    if (urls.some((u) => !sameSite(u, urls[0]!))) throw new Error("All pages must be on the same website as the first address.");
    await assertWorkspace(context.supabase, context.userId, data.workspace_id);
    await limit(context.userId, "knowledge_source");
    const { crawlSite } = await import("./knowledge.server");
    const { pages } = await crawlSite(urls, data.pages);
    if (!pages.length) return { id: null, status: "failed" as const, error: "We couldn't read that website. It may block automated access or not be a public page." };
    const text = pages.map((p) => `Page: ${p.title || p.url}\n${p.text}`).join("\n\n");
    const host = new URL(pages[0]!.url).hostname.replace(/^www\./, "");
    const id = await reserve(context.userId, { kind: "website", title: `${host} (${pages.length} page${pages.length === 1 ? "" : "s"})`, workspace_id: data.workspace_id, bytes: new TextEncoder().encode(text).byteLength, url: pages[0]!.url, mime: "text/html" });
    return { id, pages: pages.map((p) => p.url), ...(await finish(context.userId, id, text)) };
  });

export const importKnowledgeDoc = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { docId: string; workspace_id?: string | null }) => z.object({ docId: uuid, workspace_id: scope }).parse(d))
  .handler(async ({ data, context }) => {
    // Read through the caller's RLS client: only docs they can open are importable.
    const { data: doc } = await context.supabase.from("space_docs").select("id,org_id,space_id,title,body_json").eq("id", data.docId).is("archived_at", null).maybeSingle();
    if (!doc) throw new Error("Doc not found.");
    const text = docPlainText(doc.body_json);
    await assertWorkspace(context.supabase, context.userId, data.workspace_id);
    await limit(context.userId, "knowledge_source");
    const link = `/workspace?org=${doc.org_id}&space=${doc.space_id}&tab=docs&doc=${doc.id}`;
    const id = await reserve(context.userId, { kind: "doc", title: doc.title || "Untitled doc", workspace_id: data.workspace_id, bytes: new TextEncoder().encode(text).byteLength, url: link, mime: "text/plain" });
    return { id, ...(await finish(context.userId, id, `${doc.title}\n\n${text}`)) };
  });

export const deleteKnowledgeSource = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { id: string }) => z.object({ id: uuid }).parse(d))
  .handler(async ({ data, context }) => {
    await limit(context.userId, "write");
    const { deleteSourceData, KnowledgeError } = await import("./knowledge.server");
    try { await deleteSourceData(await adminDb(), context.userId, data.id); }
    catch (e) { throw new Error(e instanceof KnowledgeError ? e.message : "Could not delete this source."); }
    return { ok: true };
  });

// ------------------------------------------------------------------ suggestions + health

export const confirmSuggestions = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { ids: string[] }) => z.object({ ids: z.array(uuid).min(1).max(KNOWLEDGE_LIMITS.maxSuggestions) }).parse(d))
  .handler(async ({ data, context }) => {
    await limit(context.userId, "write");
    const now = new Date().toISOString();
    const { data: rows, error } = await (await adminDb()).from("business_facts").update({ status: "confirmed", confirmed_at: now, checked_at: now }).eq("user_id", context.userId).eq("status", "proposed").in("id", data.ids).select("id");
    if (error) throw new Error("Could not confirm.");
    return { confirmed: rows?.length ?? 0 };
  });

export const editSuggestion = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { id: string; label: string; value: string }) => z.object({ id: uuid, label: z.string().trim().min(1).max(120), value: z.string().trim().min(1).max(2000) }).parse(d))
  .handler(async ({ data, context }) => {
    await limit(context.userId, "write");
    const now = new Date().toISOString();
    const { data: rows, error } = await (await adminDb()).from("business_facts").update({ label: data.label, value: data.value, status: "confirmed", confirmed_at: now, checked_at: now }).eq("id", data.id).eq("user_id", context.userId).eq("status", "proposed").select("id");
    if (error || !rows?.length) throw new Error("Could not save this suggestion.");
    return { ok: true };
  });

export const dismissSuggestion = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { id: string }) => z.object({ id: uuid }).parse(d))
  .handler(async ({ data, context }) => {
    await limit(context.userId, "write");
    const { error } = await (await adminDb()).from("business_facts").update({ status: "dismissed" }).eq("id", data.id).eq("user_id", context.userId).eq("status", "proposed");
    if (error) throw new Error("Could not dismiss.");
    return { ok: true };
  });

/** "Still true": re-confirms a confirmed fact and refreshes checked_at. */
export const reconfirmFact = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { id: string }) => z.object({ id: uuid }).parse(d))
  .handler(async ({ data, context }) => {
    await limit(context.userId, "write");
    const { data: rows, error } = await (await adminDb()).from("business_facts").update({ checked_at: new Date().toISOString() }).eq("id", data.id).eq("user_id", context.userId).eq("status", "confirmed").select("id");
    if (error || !rows?.length) throw new Error("Could not update this fact.");
    return { ok: true };
  });

/** Resolve a conflict by keeping one fact: the others are forgotten (revision history is kept). */
export const resolveFactConflict = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { keep?: string | null; drop: string[] }) => z.object({ keep: uuid.nullable().optional(), drop: z.array(uuid).min(1).max(20) }).parse(d))
  .handler(async ({ data, context }) => {
    await limit(context.userId, "write");
    const drop = data.drop.filter((id) => id !== data.keep);
    if (!drop.length) throw new Error("Nothing to resolve.");
    const db = await adminDb();
    const now = new Date().toISOString();
    if (data.keep) await db.from("business_facts").update({ checked_at: now }).eq("id", data.keep).eq("user_id", context.userId).eq("status", "confirmed");
    const { error } = await db.from("business_facts").update({ status: "forgotten", forgotten_at: now, value: "[forgotten]" }).eq("user_id", context.userId).eq("status", "confirmed").in("id", drop);
    if (error) throw new Error("Could not resolve.");
    return { ok: true };
  });

// ------------------------------------------------------------------ ask

export const askKnowledge = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { question: string; workspace_id?: string | null }) => z.object({ question: z.string().trim().min(3).max(KNOWLEDGE_LIMITS.maxQuestion), workspace_id: scope }).parse(d))
  .handler(async ({ data, context }) => {
    await assertWorkspace(context.supabase, context.userId, data.workspace_id);
    await limit(context.userId, "knowledge_ask");
    const { retrieveKnowledge, answerQuestion } = await import("./knowledge.server");
    const { AiError } = await import("./ai.server");
    const { responsesObject } = await import("./ai-responses.server");
    const material = await retrieveKnowledge(context.supabase, context.userId, data.workspace_id ?? null, data.question);
    try {
      return { ok: true as const, ...(await answerQuestion(data.question, material, (o) => responsesObject(o as never))) };
    } catch (e) {
      const reason = e instanceof AiError && e.code === "credits" ? "AI credits are exhausted, so questions can't be answered right now."
        : e instanceof AiError && e.code === "rate_limit" ? "The AI service is busy. Try again in a minute."
        : e instanceof AiError && e.code === "denied" ? "AI access isn't available for this workspace right now."
        : "The AI service is unavailable. Try again later.";
      return { ok: false as const, reason };
    }
  });

// ------------------------------------------------------------------ K2 receipts + proposals

/** Receipt items for citation ids, read through the VIEWER's RLS client: anything they can't read is counted as private. */
export const getKnowledgeReceipt = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { ids: string[] }) => z.object({ ids: z.array(z.string().max(60)).max(80) }).parse(d))
  .handler(async ({ data, context }) => {
    const { parseCitation, splitReceipt, usedKnowledgeIds } = await import("./knowledge-context");
    const ids = usedKnowledgeIds(data.ids);
    const by = (k: string) => ids.map(parseCitation).filter((c) => c?.kind === k).map((c) => c!.id);
    const sb = context.supabase;
    const none = Promise.resolve({ data: [] as never[] });
    const [facts, offers, chunks, proof] = await Promise.all([
      by("fact").length ? sb.from("business_facts").select("id,section,label,value,org_id").in("id", by("fact")) : none,
      by("offer").length ? sb.from("offers").select("id,title,fields").in("id", by("offer")) : none,
      by("chunk").length ? sb.from("knowledge_chunks").select("id,text,source_id,org_id,knowledge_sources(title)").in("id", by("chunk")) : none,
      by("proof").length ? sb.from("proof_items").select("id,title,detail,metric").in("id", by("proof")) : none,
    ]);
    const snip = (s: string | null | undefined) => (s ?? "").replace(/\s+/g, " ").trim().slice(0, 140);
    type Item = { cid: string; kind: "fact" | "offer" | "chunk" | "proof"; title: string; snippet: string; href: string; team?: boolean };
    const readable: Item[] = [
      ...((facts.data ?? []) as { id: string; label: string; value: string; org_id: string | null }[]).map((f) => ({ cid: `fact:${f.id}`, kind: "fact" as const, title: f.label, snippet: snip(f.value), href: f.org_id ? `/knowledge?scope=${f.org_id}&tab=facts` : "/knowledge?tab=facts", ...(f.org_id ? { team: true } : {}) })),
      ...((offers.data ?? []) as { id: string; title: string; fields: Record<string, unknown> | null }[]).map((o) => ({ cid: `offer:${o.id}`, kind: "offer" as const, title: o.title, snippet: snip(typeof o.fields?.["price_range"] === "string" ? `Price: ${o.fields["price_range"] as string}` : String(o.fields?.["description"] ?? "")), href: "/settings?tab=offers" })),
      ...((chunks.data ?? []) as { id: string; text: string; org_id: string | null; knowledge_sources: { title: string } | null }[]).map((c) => ({ cid: `chunk:${c.id}`, kind: "chunk" as const, title: c.knowledge_sources?.title ?? "Document", snippet: snip(c.text), href: c.org_id ? `/knowledge?scope=${c.org_id}&tab=library` : "/knowledge?tab=library", ...(c.org_id ? { team: true } : {}) })),
      ...((proof.data ?? []) as { id: string; title: string; detail: string | null; metric: string | null }[]).map((p) => ({ cid: `proof:${p.id}`, kind: "proof" as const, title: p.title, snippet: snip([p.metric, p.detail].filter(Boolean).join(" · ")), href: "/verifier?tab=proof" })),
    ];
    return splitReceipt(ids, readable);
  });

/** "Add as fact" from the Verifier ("this is true") or from an @Rover "not in your knowledge" reply. Always PROPOSED. */
export const proposeKnowledgeFact = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { origin: "verifier" | "chat"; ref: string; section: string; label: string; value: string; quote?: string | null; workspace_id?: string | null }) =>
    z.object({ origin: z.enum(["verifier", "chat"]), ref: uuid, section: z.enum(KNOWLEDGE_SECTIONS), label: z.string().trim().min(1).max(120), value: z.string().trim().min(1).max(2000), quote: z.string().trim().max(600).nullable().optional(), workspace_id: scope }).parse(d))
  .handler(async ({ data, context }) => {
    await limit(context.userId, "write");
    await assertWorkspace(context.supabase, context.userId, data.workspace_id);
    if (data.origin === "verifier") {
      // A1b: the case must be in the current account; a client case's fact becomes a team suggestion for that client.
      const { resolveScope, applyScope } = await import("./rover-scope.server");
      const r = await resolveScope(context, undefined, "read");
      const { data: v } = await applyScope(context.supabase.from("verifications").select("id"), r.scope, context.userId).eq("id", data.ref).maybeSingle();
      if (!v) throw new Error("Case not found.");
      if (r.scope.kind === "client") {
        const { suggestOrgFact, OrgKnowledgeError } = await import("./org-knowledge.server");
        try { await suggestOrgFact(context.supabase, context.userId, { orgId: r.scope.orgId, spaceId: r.scope.spaceId, section: data.section as never, label: data.label, value: data.value }); }
        catch (e) { throw new Error(e instanceof OrgKnowledgeError ? e.message : "Could not add the suggestion."); }
        return { ok: true };
      }
    } else {
      const db = await adminDb();
      const { data: run } = await db.from("workspace_agent_runs").select("id,org_id,channel_id").eq("reply_message_id", data.ref).eq("summoner_id", context.userId).maybeSingle();
      if (!run) throw new Error("Only the person who asked Rover can add this to their knowledge.");
      // K3: workspace @Rover answers from TEAM knowledge, so the gap becomes a team suggestion an owner/admin reviews.
      const { data: ch } = await db.from("channels").select("space_id").eq("id", run.channel_id).maybeSingle();
      const { suggestOrgFact, OrgKnowledgeError } = await import("./org-knowledge.server");
      try {
        await suggestOrgFact(context.supabase, context.userId, { orgId: run.org_id, spaceId: (ch?.space_id as string | null) ?? null, section: data.section as never, label: data.label, value: data.value });
      } catch (e) { throw new Error(e instanceof OrgKnowledgeError ? e.message : "Could not add the suggestion."); }
      return { ok: true };
    }
    const { error } = await (await adminDb()).from("business_facts").insert({
      user_id: context.userId, workspace_id: data.workspace_id ?? null, section: data.section, label: data.label, value: data.value, quote: data.quote ?? null,
      source_kind: data.origin, source_ref: data.origin === "verifier" ? "you confirmed in Verifier" : "asked @Rover in chat", status: "proposed",
    });
    if (error) throw new Error("Could not add the suggestion.");
    return { ok: true };
  });

/** "Fix with knowledge": a rewrite that keeps only claims backed by cited knowledge, or says proof is needed. Nothing is saved. */
export const fixWithKnowledge = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { verificationId: string }) => z.object({ verificationId: uuid }).parse(d))
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;
    const { resolveScope, applyScope } = await import("./rover-scope.server");
    const r = await resolveScope(context, undefined, "read");
    const { data: v } = await applyScope(supabase.from("verifications").select("id,source_kind,source_id,prospect_id"), r.scope, userId).eq("id", data.verificationId).maybeSingle();
    if (!v) throw new Error("Case not found.");
    await limit(userId, "knowledge_ask");
    const { loadSource } = await import("./verify/verify.server");
    const src = await loadSource(await adminDb(), userId, v.source_kind as never, v.source_id, r.scope);
    if (!src) throw new Error("Draft not found.");
    const { data: fs } = await supabase.from("verification_findings").select("sentence,reason,rule").eq("verification_id", v.id).eq("resolved", "open").limit(20);
    const workspaceId = r.scope.kind === "personal" && v.prospect_id ? (await applyScope(supabase.from("prospects").select("workspace_id"), r.scope, userId).eq("id", v.prospect_id).maybeSingle()).data?.workspace_id ?? null : null;
    const { getKnowledgeContext } = await import("./knowledge-context.server");
    const k = await getKnowledgeContext({ db: supabase, userId, workspaceId, task: "verify", query: src.body.slice(0, 300), budget: 2500, scope: r.scope });
    const { responsesObject } = await import("./ai-responses.server");
    const { AiError } = await import("./ai.server");
    const { fenceUntrusted } = await import("./agents/guardrails");
    try {
      const out = await responsesObject<{ rewrite: string; used_ids: string[]; needs_proof: boolean }>({
        instructions: `Rewrite the draft so every price, result, percentage and client name is backed by an AUTHORITATIVE or PROOF knowledge item; remove or soften anything unsupported. Keep the tone and length. Use banned-phrase rules from Voice. Do not add citation ids to the text. List the ids you relied on in used_ids. If a key claim can only be fixed by adding proof, set needs_proof true.\n${k.prompt || "No knowledge is available: remove unsupported claims."}`,
        user: `Draft:\n${fenceUntrusted(src.body.slice(0, 6000))}\n\nVerifier findings:\n${fenceUntrusted(fs ?? [])}`,
        schema: { type: "object", additionalProperties: false, required: ["rewrite", "used_ids", "needs_proof"], properties: { rewrite: { type: "string" }, used_ids: { type: "array", items: { type: "string" } }, needs_proof: { type: "boolean" } } },
      });
      const known = new Set(k.ids);
      return { ok: true as const, rewrite: String(out.rewrite ?? "").slice(0, 8000), used: (out.used_ids ?? []).filter((x) => known.has(x)), needsProof: Boolean(out.needs_proof) };
    } catch (e) {
      return { ok: false as const, reason: e instanceof AiError && e.code === "credits" ? "AI credits are exhausted." : "The AI service is unavailable. Try again later." };
    }
  });
