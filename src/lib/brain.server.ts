import type { SupabaseClient } from "@supabase/supabase-js";

export const BRAIN_SECTIONS = [
  "identity", "goals", "services", "ideal_client", "disqualifiers", "do_not_contact", "proof", "tone", "sales_process", "approvals",
  "faq", "objections", "voice",
] as const;

/** Confirmed facts only, company-wide plus the prospect's own client workspace. Never other workspaces. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function retrieveBrain(db: SupabaseClient<any>, userId: string, workspaceId: string | null) {
  let q = db.from("business_facts").select("section,label,value,workspace_id,source_kind,revision,checked_at")
    .eq("user_id", userId).eq("status", "confirmed").is("forgotten_at", null).limit(120);
  q = workspaceId ? q.or(`workspace_id.is.null,workspace_id.eq.${workspaceId}`) : q.is("workspace_id", null);
  const { data } = await q;
  return (data ?? []).map((f) => ({ section: f.section, label: f.label, value: String(f.value).slice(0, 600), scope: f.workspace_id ? "this client" : "company", source: f.source_kind }));
}
