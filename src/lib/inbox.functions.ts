import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import type { Json } from "@/integrations/supabase/types";
import { NOTIFICATION_KINDS } from "./inbox";

// Reads use the caller's RLS client (own rows whose subject is still readable). Writes go through inbox_command.
const uuid = z.string().uuid();
function checked<T>(r: { data: T; error: { message: string } | null }): T { if (r.error) throw new Error(r.error.message); return r.data; }

const listSchema = z.object({
  orgId: uuid,
  filter: z.enum(["all", "mentions", "assigned", "unread"]).default("all"),
  cursor: z.object({ createdAt: z.string().datetime({ offset: true }), id: uuid }).nullable().optional(),
});
export const listInbox = createServerFn({ method: "GET" }).middleware([requireSupabaseAuth])
  .inputValidator((input: z.input<typeof listSchema>) => listSchema.parse(input))
  .handler(async ({ data, context }) => {
    const { loadInboxPage } = await import("./inbox.server");
    return loadInboxPage(context.supabase, context.userId, data);
  });

export const inboxUnreadCount = createServerFn({ method: "GET" }).middleware([requireSupabaseAuth])
  .inputValidator((input: { orgId: string }) => z.object({ orgId: uuid }).parse(input))
  .handler(async ({ data, context }) => {
    const r = await context.supabase.from("notifications").select("id", { count: "exact", head: true }).eq("org_id", data.orgId).eq("user_id", context.userId).is("read_at", null).is("archived_at", null);
    if (r.error) throw new Error(r.error.message);
    return { unread: r.count ?? 0 };
  });

const ids = z.object({ ids: z.array(uuid).min(1).max(200) });
export const markNotificationsRead = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((input: z.input<typeof ids>) => ids.parse(input))
  .handler(async ({ data, context }) => checked(await context.supabase.rpc("inbox_command", { _action: "read", _data: data })));
export const markNotificationsUnread = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((input: z.input<typeof ids>) => ids.parse(input))
  .handler(async ({ data, context }) => checked(await context.supabase.rpc("inbox_command", { _action: "unread", _data: data })));
export const archiveNotifications = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((input: z.input<typeof ids>) => ids.parse(input))
  .handler(async ({ data, context }) => checked(await context.supabase.rpc("inbox_command", { _action: "archive", _data: data })));
export const markAllNotificationsRead = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((input: { orgId: string }) => z.object({ orgId: uuid }).parse(input))
  .handler(async ({ data, context }) => checked(await context.supabase.rpc("inbox_command", { _action: "read_all", _data: data })));

export const getNotificationSettings = createServerFn({ method: "GET" }).middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const row = checked(await context.supabase.from("notification_settings").select("muted_kinds,quiet_start,quiet_end,email_digest").eq("user_id", context.userId).maybeSingle());
    return { mutedKinds: row?.muted_kinds ?? [], quietStart: row?.quiet_start ?? null, quietEnd: row?.quiet_end ?? null, emailDigest: row?.email_digest ?? false };
  });
const settingsSchema = z.object({
  mutedKinds: z.array(z.enum(NOTIFICATION_KINDS)).max(NOTIFICATION_KINDS.length),
  quietStart: z.number().int().min(0).max(1439).nullable(),
  quietEnd: z.number().int().min(0).max(1439).nullable(),
  emailDigest: z.boolean(),
}).refine(v => (v.quietStart == null) === (v.quietEnd == null), "Set both quiet-hour times or neither.");
export const saveNotificationSettings = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((input: z.input<typeof settingsSchema>) => settingsSchema.parse(input))
  .handler(async ({ data, context }) => checked(await context.supabase.rpc("inbox_command", { _action: "settings", _data: data as unknown as Json })));
