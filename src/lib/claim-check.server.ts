import type { SupabaseClient } from "@supabase/supabase-js";
import type { ClaimContext } from "./claim-check";
import type { EvidenceItem } from "./evidence";
import type { ProofItem, RuleContext } from "./verify/rules";

export type FullClaimContext = ClaimContext & { rule: RuleContext };

/** Load the proof a draft may rely on: evidence, approved deliverables, offer proof, proof library, sourced titles. */
export async function loadClaimContext(db: SupabaseClient<any>, userId: string, prospectId: string | null, report?: Record<string, any> | null, scope: import("./rover-scope").Scope = { kind: "personal" }): Promise<FullClaimContext> {
  if (scope.kind === "client") return loadClientClaimContext(db, scope, prospectId, report);
  const prospectRes = prospectId ? await db.from("prospects").select("business_name,city,country,workspace_id,website").eq("id", prospectId).eq("user_id", userId).is("org_id", null).maybeSingle() : { data: null };
  const p = (prospectRes as any).data as { business_name: string; city: string | null; country: string | null; workspace_id: string | null; website: string | null } | null;
  const workspaceId = p?.workspace_id ?? null;
  const offersMod = await import("./offers.server");
  let factsQ = db.from("business_facts").select("section,label,value,workspace_id").eq("user_id", userId).eq("status", "confirmed").is("forgotten_at", null).limit(300);
  factsQ = workspaceId ? factsQ.or(`workspace_id.is.null,workspace_id.eq.${workspaceId}`) : factsQ.is("workspace_id", null);
  const [analysisRes, artifactsRes, services, leadRes, proofRes, factsRes] = await Promise.all([
    report ? Promise.resolve({ data: { analysis_json: report } }) : prospectId ? db.from("analyses").select("analysis_json").eq("prospect_id", prospectId).eq("user_id", userId).is("org_id", null).order("created_at", { ascending: false }).limit(1).maybeSingle() : Promise.resolve({ data: null }),
    prospectId ? db.from("agent_artifacts").select("kind,title,status,agent_missions!inner(prospect_id)").eq("user_id", userId).is("org_id", null).eq("status", "approved").eq("agent_missions.prospect_id", prospectId) : Promise.resolve({ data: [] }),
    offersMod.loadOffersForProspect(db, userId, workspaceId),
    prospectId ? db.from("leads").select("title,email").eq("user_id", userId).is("org_id", null).eq("prospect_id", prospectId).limit(5) : Promise.resolve({ data: [] }),
    db.from("proof_items").select("id,kind,title,detail,metric,source_url,file_path,workspace_id").eq("user_id", userId).is("org_id", null).limit(500),
    factsQ,
  ]);
  // Knowledge K2: confirmed facts (company + this client only) back prices, results and client names.
  const facts = (((factsRes as any).data ?? []) as { section: string; label: string; value: string; workspace_id: string | null }[]).filter((f) => !f.workspace_id || f.workspace_id === workspaceId);
  const kc = await import("./knowledge-context");
  const factText = facts.map((f) => `${f.label} ${f.value}`);
  const json = ((analysisRes as any).data?.analysis_json ?? {}) as Record<string, any>;
  const evidence: EvidenceItem[] = Array.isArray(json["evidence_items"]) ? json["evidence_items"] : [];
  const { proofToContext } = await import("./verify/rules");
  // Proof library: company-wide items plus this prospect's client workspace only.
  const items = (((proofRes as any).data ?? []) as ProofItem[]).filter((x) => x.workspace_id === null || x.workspace_id === workspaceId);
  const lib = proofToContext(items);
  return {
    evidence,
    deliverables: [...((artifactsRes as any).data ?? []).map((a: any) => `${a.kind} ${a.title}`), ...lib.deliverables],
    proof: [...offersMod.proofLinks(services), ...lib.proof, ...factText],
    verifiedTitles: ((leadRes as any).data ?? []).map((l: any) => l.title ?? "").filter(Boolean),
    socialFetched: false, // Rover never fetches social profile content
    rule: {
      prospect: p ? { name: p.business_name, city: p.city, country: p.country } : null,
      prices: [...services.map((s) => s.typical_pricing ?? "").filter(Boolean), ...factText.filter((t) => /[$€£৳₹]\s?\d|\d\s?(usd|eur|gbp|bdt)/i.test(t))],
      banned: kc.bannedPhrases(facts),
      doNotContact: p ? kc.matchesDoNotContact(kc.doNotContactEntries(facts), { name: p.business_name, website: p.website, emails: (((leadRes as any).data ?? []) as { email: string | null }[]).map((l) => l.email ?? "").filter(Boolean) }) : null,
      knownNumbers: [...offersMod.proofLinks(services), ...lib.proof, ...factText, ...services.map((s) => s.typical_pricing ?? "")].flatMap((t) => (t.match(/\d+(?:\.\d+)?/g) ?? []).map(Number)),
      offerText: services.map((s) => [s.description, s.example_cta].filter(Boolean).join(" ")).join(" \n"),
      evidence,
    },
  };
}

/**
 * Agency A1: claim context for a client-account record — that client's analysis/approved artifacts, offers and proof,
 * plus org-wide and that client's confirmed team facts. Never the acting user's personal facts, offers, proof or leads.
 */
async function loadClientClaimContext(db: SupabaseClient<any>, scope: { orgId: string; spaceId: string }, prospectId: string | null, report?: Record<string, any> | null): Promise<FullClaimContext> {
  const inScope = (q: any) => q.eq("org_id", scope.orgId).eq("space_id", scope.spaceId); // eslint-disable-line @typescript-eslint/no-explicit-any
  const p = prospectId ? ((await inScope(db.from("prospects").select("business_name,city,country,website").eq("id", prospectId)).maybeSingle()).data as { business_name: string; city: string | null; country: string | null; website: string | null } | null) : null;
  const offersMod = await import("./offers.server");
  const [analysisRes, artifactsRes, services, proofRes, factsRes] = await Promise.all([
    report ? Promise.resolve({ data: { analysis_json: report } }) : prospectId ? inScope(db.from("analyses").select("analysis_json").eq("prospect_id", prospectId)).order("created_at", { ascending: false }).limit(1).maybeSingle() : Promise.resolve({ data: null }),
    prospectId ? inScope(db.from("agent_artifacts").select("kind,title,status,agent_missions!inner(prospect_id)").eq("status", "approved").eq("agent_missions.prospect_id", prospectId)) : Promise.resolve({ data: [] }),
    offersMod.loadOffersForProspect(db, "", null, { kind: "client", ...scope }),
    inScope(db.from("proof_items").select("id,kind,title,detail,metric,source_url,file_path,workspace_id")).limit(500),
    db.from("business_facts").select("section,label,value,space_id").eq("org_id", scope.orgId).eq("status", "confirmed").is("forgotten_at", null).or(`space_id.is.null,space_id.eq.${scope.spaceId}`).limit(300),
  ]);
  const facts = (((factsRes as any).data ?? []) as { section: string; label: string; value: string; space_id: string | null }[]).filter((f) => !f.space_id || f.space_id === scope.spaceId);
  const kc = await import("./knowledge-context");
  const factText = facts.map((f) => `${f.label} ${f.value}`);
  const json = ((analysisRes as any).data?.analysis_json ?? {}) as Record<string, any>;
  const evidence: EvidenceItem[] = Array.isArray(json["evidence_items"]) ? json["evidence_items"] : [];
  const { proofToContext } = await import("./verify/rules");
  const lib = proofToContext(((proofRes as any).data ?? []) as ProofItem[]);
  return {
    evidence,
    deliverables: [...((artifactsRes as any).data ?? []).map((a: any) => `${a.kind} ${a.title}`), ...lib.deliverables],
    proof: [...offersMod.proofLinks(services), ...lib.proof, ...factText],
    verifiedTitles: [],
    socialFetched: false,
    rule: {
      prospect: p ? { name: p.business_name, city: p.city, country: p.country } : null,
      prices: [...services.map((s) => s.typical_pricing ?? "").filter(Boolean), ...factText.filter((t) => /[$€£৳₹]\s?\d|\d\s?(usd|eur|gbp|bdt)/i.test(t))],
      banned: kc.bannedPhrases(facts as never),
      doNotContact: p ? kc.matchesDoNotContact(kc.doNotContactEntries(facts as never), { name: p.business_name, website: p.website, emails: [] }) : null,
      knownNumbers: [...offersMod.proofLinks(services), ...lib.proof, ...factText, ...services.map((s) => s.typical_pricing ?? "")].flatMap((t) => (t.match(/\d+(?:\.\d+)?/g) ?? []).map(Number)),
      offerText: services.map((s) => [s.description, s.example_cta].filter(Boolean).join(" ")).join(" \n"),
      evidence,
    },
  };
}
