import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { CHAT_LIMITS, cleanMessage, channelSlug, validateEmoji, validateFile } from "./chat";

const uuid = z.string().uuid();
const channel = z.object({ channelId: uuid });
const message = z.object({ messageId: uuid });
function checked<T>(result: { data: T; error: { message: string } | null }): T {
  if (result.error) throw new Error(result.error.message);
  return result.data;
}
const write = <S extends z.ZodTypeAny>(action: string, schema: S) => createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: z.input<S>) => schema.parse(input) as z.output<S>)
  .handler(async ({ data, context }) => {
    const { enforceRateLimit } = await import("./rate-limit.server");
    await enforceRateLimit(context.userId, "write", undefined, true);
    return checked(await context.supabase.rpc("chat_command", { _action: action, _data: data }));
  });

export const sendMessage = write("send", channel.extend({ body: z.string().transform(cleanMessage), mentions: z.array(uuid).max(200).default([]), parentId: uuid.optional() }));
export const editMessage = write("edit", message.extend({ body: z.string().transform(cleanMessage), mentions: z.array(uuid).max(200).default([]) }));
export const deleteMessage = write("delete", message);
export const toggleReaction = write("reaction", message.extend({ emoji: z.string().transform(validateEmoji) }));
export const markRead = write("read", channel);
export const createChannel = write("create", z.object({ orgId: uuid, spaceId: uuid.optional(), name: z.string().transform(channelSlug), kind: z.enum(["public", "private"]), topic: z.string().max(250).default("") }));
export const archiveChannel = write("archive", channel);
export const renameChannel = write("rename", channel.extend({ name: z.string().transform(channelSlug) }));
export const setTopic = write("topic", channel.extend({ topic: z.string().max(250) }));
export const joinChannel = write("join", channel);
export const leaveChannel = write("leave", channel);
export const addMembers = write("add", channel.extend({ userIds: z.array(uuid).min(1).max(100) }));
export const removeMember = write("remove", channel.extend({ userId: uuid }));
export const openDm = write("dm", z.object({ orgId: uuid, spaceId: uuid.optional(), userIds: z.array(uuid).min(1).max(7) }));
export const pin = write("pin", message);
export const unpin = write("unpin", message);
export const save = write("save", message);
export const unsave = write("unsave", message);
export const attachFile = write("attach", message.extend({ path: z.string().max(300) }));

export const listChannels = createServerFn({ method: "GET" }).middleware([requireSupabaseAuth])
  .inputValidator((input: { orgId: string }) => z.object({ orgId: uuid }).parse(input))
  .handler(async ({ data, context }) => checked(await context.supabase.rpc("chat_list_channels", { _org: data.orgId })));

export const getMessages = createServerFn({ method: "GET" }).middleware([requireSupabaseAuth])
  .inputValidator((input: { channelId: string; cursor?: { createdAt: string; id: string } }) => channel.extend({ cursor: z.object({ createdAt: z.string().datetime({ offset: true }), id: uuid }).optional() }).parse(input))
  .handler(async ({ data, context }) => {
    let query = context.supabase.from("messages").select("*,message_reactions(*),message_files(*)").eq("channel_id", data.channelId).is("parent_id", null).order("created_at", { ascending: false }).order("id", { ascending: false }).limit(CHAT_LIMITS.pageSize);
    if (data.cursor) query = query.or(`created_at.lt.${data.cursor.createdAt},and(created_at.eq.${data.cursor.createdAt},id.lt.${data.cursor.id})`);
    const rows = checked(await query);
    const last = rows?.at(-1);
    return { messages: rows ?? [], nextCursor: rows?.length === 50 && last ? { createdAt: last.created_at, id: last.id } : null };
  });

export const getThread = createServerFn({ method: "GET" }).middleware([requireSupabaseAuth])
  .inputValidator((input: { messageId: string; cursor?: { createdAt: string; id: string } }) => message.extend({ cursor: z.object({ createdAt: z.string().datetime({ offset: true }), id: uuid }).optional() }).parse(input))
  .handler(async ({ data, context }) => {
    const root = checked(await context.supabase.from("messages").select("*").eq("id", data.messageId).is("parent_id", null).single());
    let query = context.supabase.from("messages").select("*,message_reactions(*),message_files(*)").eq("parent_id", root.id).order("created_at", { ascending: false }).order("id", { ascending: false }).limit(50);
    if (data.cursor) query = query.or(`created_at.lt.${data.cursor.createdAt},and(created_at.eq.${data.cursor.createdAt},id.lt.${data.cursor.id})`);
    const rows = checked(await query); const last = rows?.at(-1);
    return { root, replies: rows ?? [], nextCursor: rows?.length === 50 && last ? { createdAt: last.created_at, id: last.id } : null };
  });

export const searchMessages = createServerFn({ method: "GET" }).middleware([requireSupabaseAuth])
  .inputValidator((input: { orgId: string; channelId?: string; query: string }) => z.object({ orgId: uuid, channelId: uuid.optional(), query: z.string().trim().min(1).max(200) }).parse(input))
  .handler(async ({ data, context }) => {
    let query = context.supabase.from("messages").select("id,channel_id,body,author_id,author_kind,created_at,parent_id").eq("org_id", data.orgId).is("deleted_at", null).ilike("body", `%${data.query.replace(/[\\%_]/g, "\\$&")}%`).order("created_at", { ascending: false }).limit(50);
    if (data.channelId) query = query.eq("channel_id", data.channelId);
    return checked(await query);
  });

export const uploadFile = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((input: { channelId: string; name: string; mime: string; size: number }) => channel.extend({ name: z.string().min(1).max(250), mime: z.string().max(150), size: z.number().int() }).parse(input))
  .handler(async ({ data, context }) => {
    const name = validateFile(data.name, data.mime, data.size);
    const ticket = checked(await context.supabase.rpc("chat_command", { _action: "upload", _data: { ...data, name } })) as { path?: string };
    if (!ticket.path) throw new Error("Upload authorization unavailable.");
    // User-scoped Storage client: authorization is not bypassed with an admin signer.
    const signed = checked(await context.supabase.storage.from("workspace-files").createSignedUploadUrl(ticket.path));
    return { path: ticket.path, signedUrl: signed.signedUrl, token: signed.token };
  });

export const getFileUrl = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((input: { fileId: string }) => z.object({ fileId: uuid }).parse(input))
  .handler(async ({ data, context }) => {
    const file = checked(await context.supabase.from("message_files").select("path,message_id").eq("id", data.fileId).single());
    const msg = checked(await context.supabase.from("messages").select("deleted_at").eq("id", file.message_id).single());
    if (msg.deleted_at) throw new Error("Message deleted.");
    const signed = checked(await context.supabase.storage.from("workspace-files").createSignedUrl(file.path, CHAT_LIMITS.signedUrlSeconds, { download: true }));
    return { url: signed.signedUrl, expiresIn: CHAT_LIMITS.signedUrlSeconds };
  });