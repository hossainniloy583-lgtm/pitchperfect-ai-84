import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { KNOWLEDGE_LIMITS, KNOWLEDGE_SECTIONS } from "./knowledge";

// Knowledge K3: authenticated wrappers. Every handler authorises through the caller's RLS client in org-knowledge.server.
const uuid = z.string().uuid();
const space = uuid.nullable().optional().transform((v) => v ?? null);
const label = z.string().trim().min(1).max(120);
const value = z.string().trim().min(1).max(2000);

async function run<T>(fn: () => Promise<T>): Promise<T> {
  const { OrgKnowledgeError } = await import("./org-knowledge.server");
  try { return await fn(); }
  catch (e) {
    if (e instanceof OrgKnowledgeError) throw new Error(e.message);
    if (e instanceof Error && /up to \d+|Try again later/i.test(e.message)) throw e; // rate-limit messages
    console.error("org knowledge failed", e instanceof Error ? e.message : "unknown");
    throw new Error("Something went wrong. Try again.");
  }
}
const srv = () => import("./org-knowledge.server");

export const listMyKnowledgeOrgs = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { myOrgs } = await srv();
    const [orgs, { data: prof }] = await Promise.all([
      myOrgs(context.supabase, context.userId),
      context.supabase.from("profiles").select("knowledge_use_org").eq("id", context.userId).maybeSingle(),
    ]);
    return { orgs, useOrg: Boolean(prof?.knowledge_use_org) };
  });

export const setUseOrgKnowledge = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { on: boolean }) => z.object({ on: z.boolean() }).parse(d))
  .handler(async ({ data, context }) => {
    const { enforceRateLimit } = await import("./rate-limit.server");
    await enforceRateLimit(context.userId, "write");
    const { error } = await context.supabase.from("profiles").update({ knowledge_use_org: data.on }).eq("id", context.userId);
    if (error) throw new Error("Could not save this setting.");
    return { ok: true };
  });

export const getOrgKnowledge = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { orgId: string; spaceId?: string | null }) => z.object({ orgId: uuid, spaceId: space }).parse(d))
  .handler(({ data, context }) => run(async () => (await srv()).loadOrgKnowledge(context.supabase, data.orgId, data.spaceId, context.userId)));

export const publishToOrg = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { kind: "fact" | "source"; id: string; orgId: string; spaceId?: string | null }) => z.object({ kind: z.enum(["fact", "source"]), id: uuid, orgId: uuid, spaceId: space }).parse(d))
  .handler(({ data, context }) => run(async () => {
    const s = await srv();
    return data.kind === "fact"
      ? s.publishFact(context.supabase, context.userId, { factId: data.id, orgId: data.orgId, spaceId: data.spaceId })
      : s.publishSource(context.supabase, context.userId, { sourceId: data.id, orgId: data.orgId, spaceId: data.spaceId });
  }));

export const createOrgFactFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { orgId: string; spaceId?: string | null; section: string; label: string; value: string }) => z.object({ orgId: uuid, spaceId: space, section: z.enum(KNOWLEDGE_SECTIONS), label, value }).parse(d))
  .handler(({ data, context }) => run(async () => (await srv()).createOrgFact(context.supabase, context.userId, data)));

export const suggestOrgFactFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { orgId: string; spaceId?: string | null; section: string; label: string; value: string }) => z.object({ orgId: uuid, spaceId: space, section: z.enum(KNOWLEDGE_SECTIONS), label, value }).parse(d))
  .handler(({ data, context }) => run(async () => (await srv()).suggestOrgFact(context.supabase, context.userId, data)));

export const editOrgFactFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { id: string; label: string; value: string }) => z.object({ id: uuid, label, value }).parse(d))
  .handler(({ data, context }) => run(async () => (await srv()).editOrgFact(context.supabase, context.userId, data)));

export const archiveOrgFactFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { id: string }) => z.object({ id: uuid }).parse(d))
  .handler(({ data, context }) => run(async () => (await srv()).archiveOrgFact(context.supabase, context.userId, data.id)));

export const removeOrgSourceFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { id: string }) => z.object({ id: uuid }).parse(d))
  .handler(({ data, context }) => run(async () => (await srv()).removeOrgSource(context.supabase, context.userId, data.id)));

export const reviewOrgSuggestionFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { id: string; decision: "approve" | "reject"; label?: string; value?: string }) => z.object({ id: uuid, decision: z.enum(["approve", "reject"]), label: label.optional(), value: value.optional() }).parse(d))
  .handler(({ data, context }) => run(async () => (await srv()).reviewOrgSuggestion(context.supabase, context.userId, data)));

export const getOrgSourceFileUrl = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { id: string }) => z.object({ id: uuid }).parse(d))
  .handler(async ({ data, context }) => {
    // RLS on knowledge_sources + the org file storage policy decide; the caller's client signs the URL.
    const { data: src } = await context.supabase.from("knowledge_sources").select("file_path,title").eq("id", data.id).not("org_id", "is", null).is("deleted_at", null).maybeSingle();
    if (!src?.file_path) throw new Error("No file for this source.");
    const { data: signed, error } = await context.supabase.storage.from("knowledge-files").createSignedUrl(src.file_path, KNOWLEDGE_LIMITS.signedUrlSeconds, { download: src.title });
    if (error || !signed) throw new Error("Could not open this file.");
    return { url: signed.signedUrl };
  });

export const askOrgKnowledge = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { orgId: string; spaceId?: string | null; question: string }) => z.object({ orgId: uuid, spaceId: space, question: z.string().trim().min(3).max(KNOWLEDGE_LIMITS.maxQuestion) }).parse(d))
  .handler(({ data, context }) => run(async () => {
    const { enforceRateLimit } = await import("./rate-limit.server");
    await enforceRateLimit(context.userId, "knowledge_ask", "You can ask up to 30 questions an hour. Try again later.");
    const material = await (await srv()).retrieveOrgKnowledge(context.supabase, data.orgId, data.spaceId, data.question);
    const { answerQuestion } = await import("./knowledge.server");
    const { AiError } = await import("./ai.server");
    const { responsesObject } = await import("./ai-responses.server");
    try {
      return { ok: true as const, ...(await answerQuestion(data.question, material, (o) => responsesObject(o as never))) };
    } catch (e) {
      const reason = e instanceof AiError && e.code === "credits" ? "AI credits are exhausted, so questions can't be answered right now."
        : e instanceof AiError && e.code === "rate_limit" ? "The AI service is busy. Try again in a minute."
        : "The AI service is unavailable. Try again later.";
      return { ok: false as const, reason };
    }
  }));

// ------------------------------------------------------------------ team library sources (add or suggest, review)
const srcSrv = () => import("./org-sources.server");

export const addOrgTextFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { orgId: string; spaceId?: string | null; title: string; text: string }) => z.object({ orgId: uuid, spaceId: space, title: z.string().trim().min(1).max(200), text: z.string().trim().min(20, "Paste at least 20 characters.").max(KNOWLEDGE_LIMITS.maxPasteChars, "Pasted text can be up to 50,000 characters.") }).parse(d))
  .handler(({ data, context }) => run(async () => (await srcSrv()).addOrgText(context.supabase, context.userId, data)));

export const addOrgWebsiteFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { orgId: string; spaceId?: string | null; urls: string[]; pages: number }) => z.object({ orgId: uuid, spaceId: space, urls: z.array(z.string().trim().min(4).max(2048)).min(1).max(KNOWLEDGE_LIMITS.maxPages), pages: z.number().int().min(1).max(KNOWLEDGE_LIMITS.maxPages) }).parse(d))
  .handler(({ data, context }) => run(async () => (await srcSrv()).addOrgWebsite(context.supabase, context.userId, data)));

export const addOrgDocFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { orgId: string; spaceId?: string | null; docId: string }) => z.object({ orgId: uuid, spaceId: space, docId: uuid }).parse(d))
  .handler(({ data, context }) => run(async () => (await srcSrv()).addOrgDoc(context.supabase, context.userId, data)));

export const startOrgUploadFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { orgId: string; spaceId?: string | null; name: string; size: number }) => z.object({ orgId: uuid, spaceId: space, name: z.string().trim().min(1).max(200), size: z.number().int() }).parse(d))
  .handler(({ data, context }) => run(async () => (await srcSrv()).startOrgUpload(context.supabase, context.userId, data)));

export const finishOrgUploadFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { id: string }) => z.object({ id: uuid }).parse(d))
  .handler(({ data, context }) => run(async () => (await srcSrv()).finishOrgUpload(context.supabase, context.userId, data.id)));

export const reviewOrgSourceFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { id: string; decision: "approve" | "reject" }) => z.object({ id: uuid, decision: z.enum(["approve", "reject"]) }).parse(d))
  .handler(({ data, context }) => run(async () => (await srcSrv()).reviewOrgSource(context.supabase, context.userId, data)));
