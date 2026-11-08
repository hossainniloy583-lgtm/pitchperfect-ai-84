import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { CHAT_LIMITS, cleanMessage, channelSlug, validateEmoji, validateFile } from "./chat";
import { channelViewSchema } from "./chat-ui";

function required<T>(result: { data: T; error: { message: string } | null }): NonNullable<T> {
  if (result.error) throw new Error(result.error.message);
  if (result.data == null) throw new Error("Record unavailable.");
  return result.data;
}
const uuid = z.string().uuid();
const channel = z.object({ channelId: uuid });
const message = z.object({ messageId: uuid });
function checked<T>(result: { data: T; error: { message: string } | null }): T {
  if (result.error) throw new Error(result.error.message);
  return result.data;
}
const sendMessageSchema = channel.extend({ body: z.string().transform(cleanMessage), mentions: z.array(uuid).max(200).default([]), parentId: uuid.optional() });
export const sendMessage = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((input: z.input<typeof sendMessageSchema>) => sendMessageSchema.parse(input))
  .handler(async ({ data, context }) => {
    const { enforceRateLimit } = await import("./rate-limit.server");
    await enforceRateLimit(context.userId, "write", undefined, true);
    return checked(await context.supabase.rpc("chat_command", { _action: "send", _data: data }));
  });

const editMessageSchema = message.extend({ body: z.string().transform(cleanMessage), mentions: z.array(uuid).max(200).default([]) });
export const editMessage = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((input: z.input<typeof editMessageSchema>) => editMessageSchema.parse(input))
  .handler(async ({ data, context }) => {
    const { enforceRateLimit } = await import("./rate-limit.server");
    await enforceRateLimit(context.userId, "write", undefined, true);
    return checked(await context.supabase.rpc("chat_command", { _action: "edit", _data: data }));
  });

const deleteMessageSchema = message;
export const deleteMessage = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((input: z.input<typeof deleteMessageSchema>) => deleteMessageSchema.parse(input))
  .handler(async ({ data, context }) => {
    const { enforceRateLimit } = await import("./rate-limit.server");
    await enforceRateLimit(context.userId, "write", undefined, true);
    return checked(await context.supabase.rpc("chat_command", { _action: "delete", _data: data }));
  });

const toggleReactionSchema = message.extend({ emoji: z.string().transform(validateEmoji) });
export const toggleReaction = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((input: z.input<typeof toggleReactionSchema>) => toggleReactionSchema.parse(input))
  .handler(async ({ data, context }) => {
    const { enforceRateLimit } = await import("./rate-limit.server");
    await enforceRateLimit(context.userId, "write", undefined, true);
    return checked(await context.supabase.rpc("chat_command", { _action: "reaction", _data: data }));
  });

const markReadSchema = channel;
export const markRead = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((input: z.input<typeof markReadSchema>) => markReadSchema.parse(input))
  .handler(async ({ data, context }) => {
    const { enforceRateLimit } = await import("./rate-limit.server");
    await enforceRateLimit(context.userId, "write", undefined, true);
    return checked(await context.supabase.rpc("chat_command", { _action: "read", _data: data }));
  });

const createChannelSchema = z.object({ orgId: uuid, spaceId: uuid.optional(), name: z.string().transform(channelSlug), kind: z.enum(["public", "private"]), topic: z.string().max(250).default("") });
export const createChannel = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((input: z.input<typeof createChannelSchema>) => createChannelSchema.parse(input))
  .handler(async ({ data, context }) => {
    const { enforceRateLimit } = await import("./rate-limit.server");
    await enforceRateLimit(context.userId, "write", undefined, true);
    return checked(await context.supabase.rpc("chat_command", { _action: "create", _data: data }));
  });

const archiveChannelSchema = channel;
export const archiveChannel = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((input: z.input<typeof archiveChannelSchema>) => archiveChannelSchema.parse(input))
  .handler(async ({ data, context }) => {
    const { enforceRateLimit } = await import("./rate-limit.server");
    await enforceRateLimit(context.userId, "write", undefined, true);
    return checked(await context.supabase.rpc("chat_command", { _action: "archive", _data: data }));
  });

const renameChannelSchema = channel.extend({ name: z.string().transform(channelSlug) });
export const renameChannel = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((input: z.input<typeof renameChannelSchema>) => renameChannelSchema.parse(input))
  .handler(async ({ data, context }) => {
    const { enforceRateLimit } = await import("./rate-limit.server");
    await enforceRateLimit(context.userId, "write", undefined, true);
    return checked(await context.supabase.rpc("chat_command", { _action: "rename", _data: data }));
  });

const setTopicSchema = channel.extend({ topic: z.string().max(250) });
export const setTopic = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((input: z.input<typeof setTopicSchema>) => setTopicSchema.parse(input))
  .handler(async ({ data, context }) => {
    const { enforceRateLimit } = await import("./rate-limit.server");
    await enforceRateLimit(context.userId, "write", undefined, true);
    return checked(await context.supabase.rpc("chat_command", { _action: "topic", _data: data }));
  });

const joinChannelSchema = channel;
export const joinChannel = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((input: z.input<typeof joinChannelSchema>) => joinChannelSchema.parse(input))
  .handler(async ({ data, context }) => {
    const { enforceRateLimit } = await import("./rate-limit.server");
    await enforceRateLimit(context.userId, "write", undefined, true);
    return checked(await context.supabase.rpc("chat_command", { _action: "join", _data: data }));
  });

const leaveChannelSchema = channel;
export const leaveChannel = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((input: z.input<typeof leaveChannelSchema>) => leaveChannelSchema.parse(input))
  .handler(async ({ data, context }) => {
    const { enforceRateLimit } = await import("./rate-limit.server");
    await enforceRateLimit(context.userId, "write", undefined, true);
    return checked(await context.supabase.rpc("chat_command", { _action: "leave", _data: data }));
  });

const addMembersSchema = channel.extend({ userIds: z.array(uuid).min(1).max(100) });
export const addMembers = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((input: z.input<typeof addMembersSchema>) => addMembersSchema.parse(input))
  .handler(async ({ data, context }) => {
    const { enforceRateLimit } = await import("./rate-limit.server");
    await enforceRateLimit(context.userId, "write", undefined, true);
    return checked(await context.supabase.rpc("chat_command", { _action: "add", _data: data }));
  });

const removeMemberSchema = channel.extend({ userId: uuid });
export const removeMember = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((input: z.input<typeof removeMemberSchema>) => removeMemberSchema.parse(input))
  .handler(async ({ data, context }) => {
    const { enforceRateLimit } = await import("./rate-limit.server");
    await enforceRateLimit(context.userId, "write", undefined, true);
    return checked(await context.supabase.rpc("chat_command", { _action: "remove", _data: data }));
  });

const openDmSchema = z.object({ orgId: uuid, spaceId: uuid.optional(), userIds: z.array(uuid).min(1).max(7) });
export const openDm = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((input: z.input<typeof openDmSchema>) => openDmSchema.parse(input))
  .handler(async ({ data, context }) => {
    const { enforceRateLimit } = await import("./rate-limit.server");
    await enforceRateLimit(context.userId, "write", undefined, true);
    return checked(await context.supabase.rpc("chat_command", { _action: "dm", _data: data }));
  });

const pinSchema = message;
export const pin = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((input: z.input<typeof pinSchema>) => pinSchema.parse(input))
  .handler(async ({ data, context }) => {
    const { enforceRateLimit } = await import("./rate-limit.server");
    await enforceRateLimit(context.userId, "write", undefined, true);
    return checked(await context.supabase.rpc("chat_command", { _action: "pin", _data: data }));
  });

const unpinSchema = message;
export const unpin = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((input: z.input<typeof unpinSchema>) => unpinSchema.parse(input))
  .handler(async ({ data, context }) => {
    const { enforceRateLimit } = await import("./rate-limit.server");
    await enforceRateLimit(context.userId, "write", undefined, true);
    return checked(await context.supabase.rpc("chat_command", { _action: "unpin", _data: data }));
  });

const saveSchema = message;
export const save = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((input: z.input<typeof saveSchema>) => saveSchema.parse(input))
  .handler(async ({ data, context }) => {
    const { enforceRateLimit } = await import("./rate-limit.server");
    await enforceRateLimit(context.userId, "write", undefined, true);
    return checked(await context.supabase.rpc("chat_command", { _action: "save", _data: data }));
  });

const unsaveSchema = message;
export const unsave = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((input: z.input<typeof unsaveSchema>) => unsaveSchema.parse(input))
  .handler(async ({ data, context }) => {
    const { enforceRateLimit } = await import("./rate-limit.server");
    await enforceRateLimit(context.userId, "write", undefined, true);
    return checked(await context.supabase.rpc("chat_command", { _action: "unsave", _data: data }));
  });

const attachFileSchema = message.extend({ path: z.string().max(300) });
export const attachFile = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((input: z.input<typeof attachFileSchema>) => attachFileSchema.parse(input))
  .handler(async ({ data, context }) => {
    const { enforceRateLimit } = await import("./rate-limit.server");
    await enforceRateLimit(context.userId, "write", undefined, true);
    return checked(await context.supabase.rpc("chat_command", { _action: "attach", _data: data }));
  });

export const listChannels = createServerFn({ method: "GET" }).middleware([requireSupabaseAuth])
  .inputValidator((input: { orgId: string }) => z.object({ orgId: uuid }).parse(input))
  .handler(async ({ data, context }) => {
    const { loadPeople } = await import("./people.server");
    const [channels, people, spaces] = await Promise.all([
      context.supabase.rpc("chat_list_channels", { _org: data.orgId }),
      loadPeople(context.supabase, data.orgId, context.userId),
      context.supabase.from("space_members").select("user_id,space_id").eq("org_id", data.orgId),
    ]);
    const rows = z.array(channelViewSchema).parse(checked(channels) ?? []);
    const spaceRows = checked(spaces) ?? [];
    const ids = [...new Set([...people.map(m => m.id), ...spaceRows.map(m => m.user_id), ...rows.flatMap(c => c.members.map(m => m.user_id))])];
    // Labels come from the shared people read: display name first; emails only ever reach non-guests.
    return { userId: context.userId, channels: rows, people: ids.map(user_id => {
      const person = people.find(m => m.id === user_id);
      return { user_id, label: person?.name ?? `Member ${user_id.slice(0, 6)}`, role: person?.role ?? "member", spaceIds: spaceRows.filter(m => m.user_id === user_id).map(m => m.space_id) };
    }) };
  });

export const getMessages = createServerFn({ method: "GET" }).middleware([requireSupabaseAuth])
  .inputValidator((input: { channelId: string; cursor?: { createdAt: string; id: string } }) => channel.extend({ cursor: z.object({ createdAt: z.string().datetime({ offset: true }), id: uuid }).optional() }).parse(input))
  .handler(async ({ data, context }) => {
    let query = context.supabase.from("messages").select("*,message_reactions(*),message_files(*)").eq("channel_id", data.channelId).is("parent_id", null).order("created_at", { ascending: false }).order("id", { ascending: false }).limit(CHAT_LIMITS.pageSize);
    if (data.cursor) query = query.or(`created_at.lt.${data.cursor.createdAt},and(created_at.eq.${data.cursor.createdAt},id.lt.${data.cursor.id})`);
    const [result, member, pins, saved] = await Promise.all([query,
      context.supabase.from("channel_members").select("last_read_at").eq("channel_id", data.channelId).eq("user_id", context.userId).maybeSingle(),
      context.supabase.from("channel_pins").select("message_id").eq("channel_id", data.channelId),
      context.supabase.from("saved_items").select("message_id,messages(*)").eq("user_id", context.userId),
    ]);
    const rows = checked(result);
    const last = rows?.at(-1);
    return { messages: rows ?? [], lastRead: checked(member)?.last_read_at ?? null, pinIds: (checked(pins) ?? []).map(p => p.message_id), saved: checked(saved) ?? [], nextCursor: rows?.length === 50 && last ? { createdAt: last.created_at, id: last.id } : null };
  });

export const getThread = createServerFn({ method: "GET" }).middleware([requireSupabaseAuth])
  .inputValidator((input: { messageId: string; cursor?: { createdAt: string; id: string } }) => message.extend({ cursor: z.object({ createdAt: z.string().datetime({ offset: true }), id: uuid }).optional() }).parse(input))
  .handler(async ({ data, context }) => {
    const root = required(await context.supabase.from("messages").select("*").eq("id", data.messageId).is("parent_id", null).single());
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
    const signed = required(await context.supabase.storage.from("workspace-files").createSignedUploadUrl(ticket.path));
    return { path: ticket.path, signedUrl: signed.signedUrl, token: signed.token };
  });

export const getFileUrl = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((input: { fileId: string }) => z.object({ fileId: uuid }).parse(input))
  .handler(async ({ data, context }) => {
    const file = required(await context.supabase.from("message_files").select("path,message_id").eq("id", data.fileId).single());
    const msg = required(await context.supabase.from("messages").select("deleted_at").eq("id", file.message_id).single());
    if (msg.deleted_at) throw new Error("Message deleted.");
    const signed = required(await context.supabase.storage.from("workspace-files").createSignedUrl(file.path, CHAT_LIMITS.signedUrlSeconds, { download: true }));
    return { url: signed.signedUrl, expiresIn: CHAT_LIMITS.signedUrlSeconds };
  });

export const updatePresence = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((input: { channelId: string; typing: boolean }) => channel.extend({ typing: z.boolean() }).parse(input))
  .handler(async ({ data, context }) => {
    checked(await context.supabase.rpc("chat_heartbeat", { _channel: data.channelId, _typing: data.typing }));
    return { ok: true };
  });

export const getPresence = createServerFn({ method: "GET" }).middleware([requireSupabaseAuth])
  .inputValidator((input: { channelId: string }) => channel.parse(input))
  .handler(async ({ data, context }) => checked(await context.supabase.from("chat_presence")
    .select("user_id,typing_until,online_until").eq("channel_id", data.channelId).gt("online_until", new Date().toISOString())));

export const setChannelNotify = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((input: { channelId: string; notify: "all" | "mentions" | "none" }) => channel.extend({ notify: z.enum(["all", "mentions", "none"]) }).parse(input))
  .handler(async ({ data, context }) => {
    checked(await context.supabase.rpc("set_channel_notify", { _channel: data.channelId, _notify: data.notify }));
    return { ok: true };
  });