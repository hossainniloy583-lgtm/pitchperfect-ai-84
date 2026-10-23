import type { SupabaseClient } from "@supabase/supabase-js";
import type { ClaimContext } from "./claim-check";
import type { EvidenceItem } from "./evidence";
import type { ProofItem, RuleContext } from "./verify/rules";

export type FullClaimContext = ClaimContext & { rule: RuleContext };

/** Load the proof a draft may rely on: evidence, approved deliverables, offer proof, proof library, sourced titles. */
export async function loadClaimContext(db: SupabaseClient<any>, userId: string, prospectId: string | null, report?: Record<string, any> | null): Promise<FullClaimContext> {
  const prospectRes = prospectId ? await db.from("prospects").select("business_name,city,country,workspace_id").eq("id", prospectId).eq("user_id", userId).maybeSingle() : { data: null };
  const p = (prospectRes as any).data as { business_name: string; city: string | null; country: string | null; workspace_id: string | null } | null;
  const workspaceId = p?.workspace_id ?? null;
  const offersMod = await import("./offers.server");
  const [analysisRes, artifactsRes, services, leadRes, proofRes] = await Promise.all([
    report ? Promise.resolve({ data: { analysis_json: report } }) : prospectId ? db.from("analyses").select("analysis_json").eq("prospect_id", prospectId).eq("user_id", userId).order("created_at", { ascending: false }).limit(1).maybeSingle() : Promise.resolve({ data: null }),
    prospectId ? db.from("agent_artifacts").select("kind,title,status,agent_missions!inner(prospect_id)").eq("user_id", userId).eq("status", "approved").eq("agent_missions.prospect_id", prospectId) : Promise.resolve({ data: [] }),
    offersMod.loadOffersForProspect(db, userId, workspaceId),
    prospectId ? db.from("leads").select("title").eq("user_id", userId).eq("prospect_id", prospectId).limit(5) : Promise.resolve({ data: [] }),
    db.from("proof_items").select("id,kind,title,detail,metric,source_url,file_path,workspace_id").eq("user_id", userId).limit(500),
  ]);
  const json = ((analysisRes as any).data?.analysis_json ?? {}) as Record<string, any>;
  const evidence: EvidenceItem[] = Array.isArray(json["evidence_items"]) ? json["evidence_items"] : [];
  const { proofToContext } = await import("./verify/rules");
  // Proof library: company-wide items plus this prospect's client workspace only.
  const items = (((proofRes as any).data ?? []) as ProofItem[]).filter((x) => x.workspace_id === null || x.workspace_id === workspaceId);
  const lib = proofToContext(items);
  return {
    evidence,
    deliverables: [...((artifactsRes as any).data ?? []).map((a: any) => `${a.kind} ${a.title}`), ...lib.deliverables],
    proof: [...offersMod.proofLinks(services), ...lib.proof],
    verifiedTitles: ((leadRes as any).data ?? []).map((l: any) => l.title ?? "").filter(Boolean),
    socialFetched: false, // Rover never fetches social profile content
    rule: {
      prospect: p ? { name: p.business_name, city: p.city, country: p.country } : null,
      prices: services.map((s) => s.typical_pricing ?? "").filter(Boolean),
      offerText: services.map((s) => [s.description, s.example_cta].filter(Boolean).join(" ")).join(" \n"),
      evidence,
    },
  };
}
