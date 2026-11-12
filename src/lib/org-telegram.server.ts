import { orgTelegramAlertText, type OrgTelegramKind } from "./org-telegram";

type Admin = Awaited<typeof import("@/integrations/supabase/client.server")>["supabaseAdmin"];
type Send = (chat: string, text: string) => Promise<unknown>;

/** Bounded service-side delivery. Alert rows and outbound text never contain message bodies or contact details. */
export async function deliverOrgTelegramAlerts(admin: Admin, deps: { send?: Send; now?: Date; limit?: number } = {}) {
  if (!process.env["TELEGRAM_BOT_TOKEN"] && !deps.send) return { inactive: true, delivered: 0 };
  const now = deps.now ?? new Date();
  const send = deps.send ?? (async (chat: string, text: string) => (await import("./channels/telegram-api.server")).sendTelegram(chat, text));
  const { data: rows, error } = await admin.from("org_telegram_notifications").select("id,org_id,link_id,kind,target_id,attempts").is("delivered_at", null).order("created_at").limit(Math.min(30, deps.limit ?? 20));
  if (error) throw new Error("Organization Telegram queue unavailable");
  let delivered = 0;
  for (const row of rows ?? []) {
    const { data: link } = await admin.from("org_telegram_links").select("id,external_chat_id,notifications").eq("id", row.link_id).eq("org_id", row.org_id).is("revoked_at", null).maybeSingle();
    if (!link || (link.notifications as Record<string, boolean>)[row.kind] === false) {
      await admin.from("org_telegram_notifications").update({ delivered_at: now.toISOString(), claim_until: null }).eq("id", row.id);
      continue;
    }
    const { data: claimed } = await admin.from("org_telegram_notifications").update({ claim_until: new Date(now.getTime() + 60_000).toISOString(), attempts: row.attempts + 1 }).eq("id", row.id).is("delivered_at", null).select("id");
    if (!claimed?.length) continue;
    try {
      await send(link.external_chat_id, orgTelegramAlertText(row.kind as OrgTelegramKind));
      await admin.from("org_telegram_notifications").update({ delivered_at: now.toISOString(), claim_until: null }).eq("id", row.id);
      delivered++;
    } catch {
      // Retry later with a bounded lease. No provider response, destination or message content is logged.
      await admin.from("org_telegram_notifications").update({ claim_until: new Date(now.getTime() + Math.min(3600, 60 * 2 ** row.attempts) * 1000).toISOString(), ...(row.attempts >= 4 ? { delivered_at: now.toISOString() } : {}) }).eq("id", row.id);
    }
  }
  return { delivered, inspected: rows?.length ?? 0 };
}

export async function queueSlaTelegramAlerts(admin: Admin, orgId: string, clients: { spaceId?: string; health: string }[]) {
  for (const client of clients.filter(item => item.health === "At risk" && Boolean(item.spaceId)).slice(0, 20)) {
    await admin.rpc("queue_org_telegram_alert", { _org: orgId, _kind: "sla_at_risk", _target: client.spaceId!, _dedupe: `sla:${client.spaceId}:${new Date().toISOString().slice(0, 10)}` });
  }
}
