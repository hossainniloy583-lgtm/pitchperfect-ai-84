import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import type { Json } from "@/integrations/supabase/types";
import { AVATAR_LIMITS, AVATAR_TYPES, safeTimeZone, validateAvatar } from "./inbox";

// Profiles are written only through profile_command (caller-own) and, for avatar bytes, by the server after validation.
const uuid = z.string().uuid();
function checked<T>(r: { data: T; error: { message: string } | null }): T { if (r.error) throw new Error(r.error.message); return r.data; }

export const listWorkspacePeople = createServerFn({ method: "GET" }).middleware([requireSupabaseAuth])
  .inputValidator((input: { orgId: string }) => z.object({ orgId: uuid }).parse(input))
  .handler(async ({ data, context }) => {
    const { loadPeople } = await import("./people.server");
    return loadPeople(context.supabase, data.orgId, context.userId);
  });

export const getMyProfile = createServerFn({ method: "GET" }).middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const row = checked(await context.supabase.from("workspace_profiles").select("display_name,title,timezone,status_emoji,status_text,status_expires_at,avatar_path").eq("user_id", context.userId).maybeSingle());
    const avatarUrl = row?.avatar_path ? checked(await context.supabase.storage.from("profile-avatars").createSignedUrl(row.avatar_path, AVATAR_LIMITS.signedUrlSeconds))?.signedUrl ?? null : null;
    return { userId: context.userId, profile: row, avatarUrl };
  });

const profileSchema = z.object({
  displayName: z.string().trim().max(80),
  title: z.string().trim().max(80),
  timezone: z.string().max(64).refine(v => safeTimeZone(v) === v, "Invalid timezone"),
  statusEmoji: z.string().trim().max(16),
  statusText: z.string().trim().max(100),
  statusExpiresAt: z.string().datetime({ offset: true }).nullable(),
});
export const saveMyProfile = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((input: z.input<typeof profileSchema>) => profileSchema.parse(input))
  .handler(async ({ data, context }) => checked(await context.supabase.rpc("profile_command", { _action: "save", _data: data as unknown as Json })));

const avatarSchema = z.object({ mime: z.enum(AVATAR_TYPES), dataBase64: z.string().min(4).max(Math.ceil(AVATAR_LIMITS.maxBytes / 3) * 4 + 8) });
/** Bytes are checked here (size + magic number must match the declared type) before the server stores them at {user_id}/avatar. */
export const uploadAvatar = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((input: z.input<typeof avatarSchema>) => avatarSchema.parse(input))
  .handler(async ({ data, context }) => {
    const bytes = Uint8Array.from(atob(data.dataBase64), c => c.charCodeAt(0));
    const mime = validateAvatar(data.mime, bytes);
    const { enforceRateLimit } = await import("./rate-limit.server");
    await enforceRateLimit(context.userId, "write", undefined, true);
    // Clients have no write policy on this bucket; only validated bytes reach storage, at the caller's own fixed path.
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const path = `${context.userId}/avatar`;
    const stored = await supabaseAdmin.storage.from("profile-avatars").upload(path, bytes, { contentType: mime, upsert: true, cacheControl: "60" });
    if (stored.error) throw new Error("Avatar upload failed.");
    return checked(await context.supabase.rpc("profile_command", { _action: "avatar", _data: {} }));
  });

export const removeAvatar = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const result = checked(await context.supabase.rpc("profile_command", { _action: "avatar_clear", _data: {} }));
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    await supabaseAdmin.storage.from("profile-avatars").remove([`${context.userId}/avatar`]);
    return result;
  });
