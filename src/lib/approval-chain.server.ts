import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import { applyScope } from "./rover-scope";
import { clientGuard } from "./agency-clients.functions";

export async function loadClientApprovals(db: SupabaseClient<Database>, userId: string, orgId: string, spaceId: string) {
  await clientGuard({ supabase: db, userId }, orgId, spaceId, "read");
  const scope = { kind: "client" as const, orgId, spaceId };
  const [settings, requests, reports] = await Promise.all([
    applyScope(db.from("client_approval_settings").select("manager_review_for,updated_at"), scope, userId).maybeSingle(),
    applyScope(db.from("client_share_requests").select("id,kind,title,status,created_by,created_at,manager_required,shared_at,client_share_items(snapshot,sender_identity_id)").eq("manager_required", true).order("created_at", { ascending: false }).limit(50), scope, userId),
    applyScope(db.from("client_reports").select("id,period_kind,period_start,period_end,created_by,created_at,manager_required,shared_at,manager_decision_by").eq("manager_required", true).order("created_at", { ascending: false }).limit(50), scope, userId),
  ]);
  for (const result of [settings, requests, reports]) if (result.error) throw new Error("Approval settings are unavailable");
  return { settings: settings.data, requests: requests.data ?? [], reports: reports.data ?? [] };
}
