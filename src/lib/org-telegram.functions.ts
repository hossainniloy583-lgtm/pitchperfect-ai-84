import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { ORG_TELEGRAM_KINDS, orgTelegramPreferences } from "./org-telegram";

const orgInput = z.object({ orgId: z.string().uuid() });
type Context = { supabase: any; userId: string }; // eslint-disable-line @typescript-eslint/no-explicit-any
async function authorize(context: Context, orgId: string) {
  const { data: role, error } = await context.supabase.rpc("workspace_role", { _org: orgId });
  if (error || !["owner", "admin"].includes(role)) throw new Error("Owner or admin required");
  const { enforceRateLimit } = await import("./rate-limit.server");
  await enforceRateLimit(context.userId, "write", undefined, true);
}
async function adminDb() { return (await import("@/integrations/supabase/client.server")).supabaseAdmin; }

export const getOrgTelegram = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth]).inputValidator(orgInput).handler(async ({ data, context }) => {
  await authorize(context, data.orgId);
  const admin = await adminDb();
  const { data: link, error } = await admin.from("org_telegram_links").select("id,username,notifications,linked_at,last_seen_at").eq("org_id", data.orgId).is("revoked_at", null).maybeSingle();
  if (error) throw new Error("Telegram settings unavailable");
  return { configured: Boolean(process.env["TELEGRAM_BOT_TOKEN"]), link, kinds: ORG_TELEGRAM_KINDS };
});

export const connectOrgTelegram = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth]).inputValidator(orgInput).handler(async ({ data, context }) => {
  await authorize(context, data.orgId);
  if (!process.env["TELEGRAM_BOT_TOKEN"]) throw new Error("Telegram: not configured");
  const { telegram, registerTelegramWebhook } = await import("./channels/telegram-api.server");
  await registerTelegramWebhook();
  const bot = await telegram<{ username: string }>("getMe", {});
  if (!/^[a-zA-Z0-9_]+$/.test(bot.username)) throw new Error("Telegram bot unavailable");
  const admin = await adminDb();
  const { data: existing } = await admin.from("org_telegram_links").select("id").eq("org_id", data.orgId).is("revoked_at", null).maybeSingle();
  if (existing) throw new Error("Telegram is already connected for this organization");
  const { opaque, hash } = await import("./channels/crypto.server");
  const code = `org_${opaque()}`;
  await admin.from("org_telegram_link_codes").update({ consumed_at: new Date().toISOString() }).eq("org_id", data.orgId).is("consumed_at", null);
  const { error } = await admin.from("org_telegram_link_codes").insert({ org_id: data.orgId, created_by: context.userId, code_hash: hash(code), expires_at: new Date(Date.now() + 600_000).toISOString() });
  if (error) throw new Error("Could not create the one-time Telegram link");
  return { url: `https://t.me/${bot.username}?start=${code}`, expiresAt: new Date(Date.now() + 600_000).toISOString() };
});

export const updateOrgTelegram = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth]).inputValidator(orgInput.extend({ disconnect: z.boolean().optional(), notifications: z.record(z.enum(ORG_TELEGRAM_KINDS), z.boolean()).optional(), test: z.boolean().optional() })).handler(async ({ data, context }) => {
  await authorize(context, data.orgId);
  const admin = await adminDb();
  const { data: link, error } = await admin.from("org_telegram_links").select("*").eq("org_id", data.orgId).is("revoked_at", null).maybeSingle();
  if (error || !link) throw new Error("Telegram is not connected");
  if (data.test) {
    const { sendTelegram } = await import("./channels/telegram-api.server");
    await sendTelegram(link.external_chat_id, "Rover organization alerts are connected. Open Rover to review.");
    return { ok: true };
  }
  const patch: { notifications?: Record<string, boolean>; revoked_at?: string } = {};
  if (data.notifications) patch["notifications"] = { ...(link.notifications as Record<string, boolean>), ...orgTelegramPreferences(data.notifications) };
  if (data.disconnect) patch["revoked_at"] = new Date().toISOString();
  const { error: updateError } = await admin.from("org_telegram_links").update(patch).eq("id", link.id).eq("org_id", data.orgId).is("revoked_at", null);
  if (updateError) throw new Error("Could not save Telegram settings");
  return { ok: true };
});
