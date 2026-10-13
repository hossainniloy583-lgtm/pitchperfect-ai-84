import type { SupabaseClient } from "@supabase/supabase-js";
import type { ClaimContext } from "./claim-check";
import type { EvidenceItem } from "./evidence";

/** Load the proof a draft may rely on: evidence, approved deliverables, service proof, sourced titles. */
export async function loadClaimContext(db: SupabaseClient<any>, userId: string, prospectId: string, report?: Record<string, any> | null): Promise<ClaimContext> {
  const [analysisRes, artifactsRes, servicesRes, leadRes] = await Promise.all([
    report ? Promise.resolve({ data: { analysis_json: report } }) : db.from("analyses").select("analysis_json").eq("prospect_id", prospectId).eq("user_id", userId).order("created_at", { ascending: false }).limit(1).maybeSingle(),
    db.from("agent_artifacts").select("kind,title,status,agent_missions!inner(prospect_id)").eq("user_id", userId).eq("status", "approved").eq("agent_missions.prospect_id", prospectId),
    db.from("user_services").select("proof").eq("user_id", userId),
    db.from("leads").select("title").eq("user_id", userId).eq("prospect_id", prospectId).limit(5),
  ]);
  const json = ((analysisRes as any).data?.analysis_json ?? {}) as Record<string, any>;
  const evidence: EvidenceItem[] = Array.isArray(json["evidence_items"]) ? json["evidence_items"] : [];
  return {
    evidence,
    deliverables: ((artifactsRes as any).data ?? []).map((a: any) => `${a.kind} ${a.title}`),
    proof: ((servicesRes as any).data ?? []).map((s: any) => s.proof ?? "").filter(Boolean),
    verifiedTitles: ((leadRes as any).data ?? []).map((l: any) => l.title ?? "").filter(Boolean),
    socialFetched: false, // Rover never fetches social profile content
  };
}
