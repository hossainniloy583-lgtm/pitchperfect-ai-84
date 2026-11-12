import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import type { Json } from "@/integrations/supabase/types";
import { cleanFields, OFFER_TEMPLATES } from "./offers";

async function assertWorkspace(supabase: { from: (t: string) => any }, userId: string, ws: string | null) { // eslint-disable-line @typescript-eslint/no-explicit-any
  if (!ws) return;
  const { data } = await supabase.from("client_workspaces").select("id").eq("id", ws).eq("user_id", userId).maybeSingle();
  if (!data) throw new Error("Client not found.");
}

/** Agency A1b: the Offers editor works in the current account (Personal or one client). Client writes run on the
 * service client only after resolveScope's role check; legacy client workspaces are Personal-only. */
async function scoped(context: { supabase: unknown; userId: string }, action: "read" | "create" | "edit" | "delete") {
  const m = await import("./rover-scope.server");
  const r = await m.resolveScope(context, undefined, action);
  return { r, own: <Q,>(q: Q) => m.applyScope(q, r.scope, context.userId), cols: () => m.scopedInsertValues(r.scope, context.userId) };
}

async function adminDb() {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  return supabaseAdmin;
}

export const listOffers = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { supabase, userId } = context;
    const { r, own } = await scoped(context, "read");
    const client = r.scope.kind === "client";
    const [offers, ws] = await Promise.all([
      own(supabase.from("offers").select("id,lineage_id,version,status,title,workspace_id,template_id,fields,updated_at")).eq("is_current", true).neq("status", "archived").order("created_at"),
      client ? Promise.resolve({ data: [] }) : supabase.from("client_workspaces").select("id,name,color").eq("user_id", userId).order("created_at"),
    ]);
    return { offers: (offers.data ?? []) as { id: string; lineage_id: string; version: number; status: string; title: string; workspace_id: string | null; template_id: string | null; fields: Json; updated_at: string }[], workspaces: (ws.data ?? []) as { id: string; name: string; color: string | null }[], client };
  });

const saveInput = z.object({
  lineage_id: z.string().uuid().optional(),
  title: z.string().trim().min(1).max(120),
  workspace_id: z.string().uuid().nullable(),
  template_id: z.string().max(40).nullable().optional(),
  fields: z.record(z.string(), z.unknown()),
  confirm: z.boolean().optional(),
});

/** Create an offer or save a new version. Templates and unconfirmed edits stay drafts. */
export const saveOffer = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => saveInput.parse(d))
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;
    const { enforceRateLimit } = await import("./rate-limit.server");
    await enforceRateLimit(userId, "write");
    const { r, own, cols } = await scoped(context, data.lineage_id ? "edit" : "create");
    if (data.workspace_id && r.scope.kind === "client") throw new Error("Client accounts don't use legacy client workspaces.");
    await assertWorkspace(supabase, userId, data.workspace_id);
    const template = data.template_id && OFFER_TEMPLATES.some((t) => t.id === data.template_id) ? data.template_id : null;
    const db = await adminDb();
    const fields = cleanFields(data.fields);
    let version = 1;
    let lineage: string | undefined;
    let prevStatus = "draft";
    if (data.lineage_id) {
      const { data: cur } = await own(db.from("offers").select("id,version,status").eq("lineage_id", data.lineage_id)).eq("is_current", true).maybeSingle();
      if (!cur) throw new Error("Offer not found.");
      await own(db.from("offers").update({ is_current: false }).eq("id", cur.id));
      version = cur.version + 1;
      lineage = data.lineage_id;
      prevStatus = cur.status;
    }
    const status = data.confirm ? "confirmed" : prevStatus === "confirmed" ? "confirmed" : "draft";
    const { error } = await db.from("offers").insert({
      ...cols(),
      workspace_id: data.workspace_id,
      title: data.title,
      fields: fields as never,
      status,
      version,
      template_id: template,
      ...(lineage ? { lineage_id: lineage } : {}),
    });
    if (error) throw new Error("Could not save this offer.");
    return { ok: true };
  });

export const setOfferStatus = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ lineage_id: z.string().uuid(), status: z.enum(["confirmed", "draft", "archived"]) }).parse(d))
  .handler(async ({ data, context }) => {
    const { enforceRateLimit } = await import("./rate-limit.server");
    await enforceRateLimit(context.userId, "write");
    const { own } = await scoped(context, data.status === "archived" ? "delete" : "edit");
    const db = await adminDb();
    const { error } = await own(db.from("offers").update({ status: data.status }).eq("lineage_id", data.lineage_id)).eq("is_current", true);
    if (error) throw new Error("Could not update this offer.");
    return { ok: true };
  });
