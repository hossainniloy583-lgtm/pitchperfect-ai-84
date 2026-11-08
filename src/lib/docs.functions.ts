import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import type { Json } from "@/integrations/supabase/types";
import { DOC_LIMITS, cleanDocTitle, docImagePathMatches, validateDocBody, validateDocIcon, validateDocImage, type DocBody } from "./docs";

// Every write goes through the doc_command RPC, which repeats all authorization and validation in SQL.
const uuid = z.string().uuid();
const scope = z.object({ orgId: uuid, spaceId: uuid });
const doc = z.object({ docId: uuid });
const title = z.string().max(400).transform(cleanDocTitle);
const icon = z.string().max(32).nullable().transform(v => validateDocIcon(v));
const body = z.unknown();
function checked<T>(r: { data: T; error: { message: string } | null }) { if (r.error) throw new Error(r.error.message); return r.data; }
function required<T>(r: { data: T; error: { message: string } | null }): NonNullable<T> { const value = checked(r); if (value == null) throw new Error("Page unavailable."); return value; }
const TREE_COLUMNS = "id,parent_id,title,icon,position,client_visible,archived_at,updated_at,updated_by";

export const listDocs = createServerFn({ method: "GET" }).middleware([requireSupabaseAuth])
  .inputValidator((input: z.input<typeof scope>) => scope.parse(input))
  .handler(async ({ data, context }) => (checked(await context.supabase.from("space_docs").select(TREE_COLUMNS).eq("org_id", data.orgId).eq("space_id", data.spaceId).order("position").order("id").limit(1000)) ?? []).map(r => ({ ...r, position: Number(r.position) })));
export const getDoc = createServerFn({ method: "GET" }).middleware([requireSupabaseAuth])
  .inputValidator((input: z.input<typeof doc>) => doc.parse(input))
  .handler(async ({ data, context }) => required(await context.supabase.from("space_docs").select("id,org_id,space_id,parent_id,title,icon,body_json,client_visible,archived_at,created_by,updated_by,created_at,updated_at").eq("id", data.docId).maybeSingle()));
export const getDocMeta = createServerFn({ method: "GET" }).middleware([requireSupabaseAuth])
  .inputValidator((input: z.input<typeof doc>) => doc.parse(input))
  .handler(async ({ data, context }) => checked(await context.supabase.from("space_docs").select("id,title,updated_at,updated_by,archived_at,client_visible").eq("id", data.docId).maybeSingle()));
export const listDocVersions = createServerFn({ method: "GET" }).middleware([requireSupabaseAuth])
  .inputValidator((input: z.input<typeof doc>) => doc.parse(input))
  .handler(async ({ data, context }) => checked(await context.supabase.from("doc_versions").select("id,version,title,author_id,created_at").eq("doc_id", data.docId).order("version", { ascending: false }).limit(DOC_LIMITS.versionsKept)) ?? []);
export const getDocVersion = createServerFn({ method: "GET" }).middleware([requireSupabaseAuth])
  .inputValidator((input: { versionId: string }) => z.object({ versionId: uuid }).parse(input))
  .handler(async ({ data, context }) => required(await context.supabase.from("doc_versions").select("id,doc_id,version,title,body_json,created_at").eq("id", data.versionId).maybeSingle()));
export const listDocTemplates = createServerFn({ method: "GET" }).middleware([requireSupabaseAuth])
  .inputValidator((input: { orgId: string }) => z.object({ orgId: uuid }).parse(input))
  .handler(async ({ data, context }) => checked(await context.supabase.from("doc_templates").select("id,org_id,name,created_at").or(`org_id.is.null,org_id.eq.${data.orgId}`).is("archived_at", null).order("org_id", { nullsFirst: true }).order("name")) ?? []);
export const listDocActivity = createServerFn({ method: "GET" }).middleware([requireSupabaseAuth])
  .inputValidator((input: z.input<typeof doc>) => doc.parse(input))
  .handler(async ({ data, context }) => checked(await context.supabase.from("doc_activity").select("id,kind,actor_id,created_at").eq("doc_id", data.docId).order("created_at", { ascending: false }).limit(50)) ?? []);

type Command = { id?: string; updated_at?: string; version?: number; conflict?: boolean; path?: string };
async function command(supabase: { rpc: (fn: "doc_command", args: { _action: string; _data: Json }) => PromiseLike<{ data: unknown; error: { message: string } | null }> }, action: string, data: Record<string, unknown>) {
  return checked(await supabase.rpc("doc_command", { _action: action, _data: data as Json })) as Command;
}

const createSchema = scope.extend({ parentId: uuid.nullable().optional(), title: title.optional(), icon: icon.optional(), templateId: uuid.optional(), bodyJson: body.optional(), clientVisible: z.boolean().optional(), position: z.number().finite().optional() });
export const createDoc = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((input: z.input<typeof createSchema>) => createSchema.parse(input))
  .handler(async ({ data, context }) => {
    if (data.bodyJson !== undefined) validateDocBody(data.bodyJson, { orgId: data.orgId });
    return command(context.supabase, "create", data);
  });
const saveSchema = doc.extend({ orgId: uuid, title: title.optional(), icon: icon.optional(), bodyJson: body.optional(), baseUpdatedAt: z.string().max(64).optional() });
export const saveDoc = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((input: z.input<typeof saveSchema>) => saveSchema.parse(input))
  .handler(async ({ data, context }) => {
    const { orgId, ...rest } = data;
    if (rest.bodyJson !== undefined) validateDocBody(rest.bodyJson, { orgId });
    return command(context.supabase, "save", rest);
  });
const moveSchema = doc.extend({ parentId: uuid.nullable(), position: z.number().finite() });
export const moveDoc = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((input: z.input<typeof moveSchema>) => moveSchema.parse(input))
  .handler(async ({ data, context }) => command(context.supabase, "move", data));
const reorderSchema = scope.extend({ parentId: uuid.nullable(), ids: z.array(uuid).max(200) });
export const reorderDocs = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((input: z.input<typeof reorderSchema>) => reorderSchema.parse(input))
  .handler(async ({ data, context }) => command(context.supabase, "reorder", data));
export const archiveDoc = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((input: z.input<typeof doc> & { archived: boolean }) => doc.extend({ archived: z.boolean() }).parse(input))
  .handler(async ({ data, context }) => command(context.supabase, data.archived ? "archive" : "unarchive", { docId: data.docId }));
export const setDocVisible = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((input: z.input<typeof doc> & { clientVisible: boolean }) => doc.extend({ clientVisible: z.boolean() }).parse(input))
  .handler(async ({ data, context }) => command(context.supabase, "visibility", data));
export const restoreDocVersion = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((input: { versionId: string }) => z.object({ versionId: uuid }).parse(input))
  .handler(async ({ data, context }) => command(context.supabase, "restore_version", data));
const templateSchema = z.object({ orgId: uuid, templateId: uuid.optional(), name: z.string().trim().min(1).max(80), bodyJson: body });
export const saveDocTemplate = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((input: z.input<typeof templateSchema>) => templateSchema.parse(input))
  .handler(async ({ data, context }) => {
    validateDocBody(data.bodyJson, { orgId: data.orgId, allowMentions: false });
    return command(context.supabase, "template_save", data);
  });
export const archiveDocTemplate = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((input: { templateId: string }) => z.object({ templateId: uuid }).parse(input))
  .handler(async ({ data, context }) => command(context.supabase, "template_archive", data));

export const uploadDocImage = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((input: { docId: string; name: string; mime: string; size: number }) => doc.extend({ name: z.string().min(1).max(250), mime: z.string().max(100), size: z.number().int() }).parse(input))
  .handler(async ({ data, context }) => {
    const name = validateDocImage(data.name, data.mime, data.size);
    const ticket = await command(context.supabase, "upload", { ...data, name });
    if (!ticket.path) throw new Error("Upload unavailable.");
    const signed = required(await context.supabase.storage.from("workspace-files").createSignedUploadUrl(ticket.path));
    return { path: ticket.path, signedUrl: signed.signedUrl };
  });
export const attachDocImage = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((input: { docId: string; path: string }) => doc.extend({ path: z.string().max(400) }).parse(input))
  .handler(async ({ data, context }) => command(context.supabase, "attach", data));
/** Short-lived signed URLs; storage RLS (doc_storage_read) decides which paths the caller may read. */
export const getDocImageUrls = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((input: { orgId: string; paths: string[] }) => z.object({ orgId: uuid, paths: z.array(z.string().max(400)).max(50) }).parse(input))
  .handler(async ({ data, context }) => {
    const paths = [...new Set(data.paths)].filter(p => docImagePathMatches(p, data.orgId));
    if (!paths.length) return {} as Record<string, string>;
    const signed = checked(await context.supabase.storage.from("workspace-files").createSignedUrls(paths, DOC_LIMITS.signedUrlSeconds)) ?? [];
    return Object.fromEntries(signed.filter(s => s.signedUrl && s.path && !s.error).map(s => [s.path as string, s.signedUrl])) as Record<string, string>;
  });
export type { DocBody };
