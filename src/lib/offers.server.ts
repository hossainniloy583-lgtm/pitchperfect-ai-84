import { offersInScope, type OfferFields } from "./offers";
import type { Scope } from "./rover-scope";

export type ScopedService = {
  id?: string;
  service_name: string;
  description: string | null;
  ideal_customer: string | null;
  problems_solved: string | null;
  typical_pricing: string | null;
  proof: string | null;
  deliverables?: string | null;
  exclusions?: string | null;
  disqualifiers?: string | null;
  qualifiers?: string | null;
  region?: string | null;
  tone?: string | null;
  example_cta?: string | null;
  citable_results?: { text: string; proof_url?: string }[];
};

/**
 * Confirmed services Rover may use for one prospect: company-wide offers plus
 * that prospect's own client offers — never another client's. Falls back to the
 * legacy service list only for accounts with no offer cards at all.
 */
export async function loadOffersForProspect(db: { from: (t: string) => any }, userId: string, workspaceId: string | null, scope: Scope = { kind: "personal" }): Promise<ScopedService[]> { // eslint-disable-line @typescript-eslint/no-explicit-any
  // Agency A1: a client account uses ONLY that client's own offers (never the acting user's personal catalogue).
  const base = db.from("offers").select("id,title,status,workspace_id,fields").eq("is_current", true);
  const { data } = scope.kind === "client" ? await base.eq("org_id", scope.orgId).eq("space_id", scope.spaceId) : await base.eq("user_id", userId).is("org_id", null);
  const rows = (data ?? []) as { id: string; title: string; status: string; workspace_id: string | null; fields: OfferFields }[];
  if (scope.kind === "client") workspaceId = null;
  if (rows.length === 0 && scope.kind === "client") return [];
  if (rows.length === 0) {
    const legacy = await db.from("user_services").select("id,service_name,description,ideal_customer,problems_solved,typical_pricing,proof").eq("user_id", userId);
    return (legacy.data ?? []) as ScopedService[];
  }
  return offersInScope(rows, workspaceId).map((o) => {
    const f = o.fields ?? {};
    return {
      id: o.id,
      service_name: o.title,
      description: f.description ?? null,
      ideal_customer: f.target_icp ?? null,
      problems_solved: f.outcomes ?? null,
      typical_pricing: f.price_range ?? null,
      proof: f.proof_url ?? null,
      deliverables: f.deliverables ?? null,
      exclusions: f.exclusions ?? null,
      disqualifiers: f.disqualifiers ?? null,
      qualifiers: f.qualifiers ?? null,
      region: f.region ?? null,
      tone: f.tone ?? null,
      example_cta: f.example_cta ?? null,
      citable_results: f.results ?? [],
    };
  });
}

/** Proof links an outreach draft may cite. */
export function proofLinks(services: ScopedService[]): string[] {
  return services.flatMap((s) => [s.proof ?? "", ...(s.citable_results ?? []).map((r) => `${r.text} ${r.proof_url ?? ""}`.trim())]).filter(Boolean);
}
