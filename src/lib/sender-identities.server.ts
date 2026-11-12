import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import { applyScope, type Scope } from "./rover-scope";
import { identityInScope, identitySendBlock, type SenderIdentity } from "./sender-identities";

type Db = SupabaseClient<Database>;

/** Enforces the selected sender at the actual send/mark-sent boundary, never just in the picker. */
export async function assertDraftSendIdentity(db: Db, userId: string, scope: Scope, draftId: string) {
  const { data: draft, error } = await applyScope(db.from("outreach_messages").select("id,channel,sender_identity_id").eq("id", draftId), scope, userId).maybeSingle();
  if (error || !draft) throw new Error("Draft not found.");
  if (draft.channel !== "email") return null;
  if (!draft.sender_identity_id) {
    if (scope.kind === "client") throw new Error("Choose a sender identity for this client draft before sending.");
    return null;
  }
  const { data: identity, error: identityError } = await db.from("sender_identities").select("id,user_id,org_id,space_id,from_name,from_email,reply_to,signature,physical_address,daily_send_cap,domain_verified").eq("id", draft.sender_identity_id).maybeSingle();
  if (identityError || !identity || !identityInScope(identity, scope, userId)) throw new Error("Sender identity is not available in this account.");
  const day = new Date(); day.setUTCHours(0, 0, 0, 0);
  const { count, error: countError } = await applyScope(db.from("prospect_activities").select("id", { count: "exact", head: true }).eq("kind", "sent").eq("channel", "email").eq("sender_identity_id", identity.id).gte("created_at", day.toISOString()), scope, userId);
  if (countError) throw new Error("Sender usage is unavailable.");
  const blocked = identitySendBlock(identity, count ?? 0);
  if (blocked) throw new Error(blocked);
  return identity as SenderIdentity;
}
