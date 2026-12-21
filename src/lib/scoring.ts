// Transparent, reproducible opportunity scoring. Pure, client-safe.
import type { EvidenceItem } from "./evidence";

export const RUBRIC_VERSION = "2026-10-v1";
export const COMPONENTS = ["fit", "need", "timing", "reachability", "evidence"] as const;
export type Component = (typeof COMPONENTS)[number];
export type Weights = Record<Component, number>;
export const DEFAULT_WEIGHTS: Weights = { fit: 30, need: 25, timing: 15, reachability: 15, evidence: 15 };

export const RUBRIC: Record<Component, { label: string; question: string }> = {
  fit: { label: "Fit", question: "How well do the user's real services match this business?" },
  need: { label: "Need", question: "Is there an evidenced gap the user can solve?" },
  timing: { label: "Timing", question: "Is there a signal this matters now (launch, hiring, change)?" },
  reachability: { label: "Reachability", question: "Is there a usable, sourced way to reach a decision-maker?" },
  evidence: { label: "Evidence", question: "How much of the above rests on fetched sources?" },
};

/** Clamp, drop junk, scale to 100. Falls back to defaults when unusable. */
export function normalizeWeights(input: unknown): Weights {
  const o = (input ?? {}) as Record<string, unknown>;
  const w = {} as Weights;
  let total = 0;
  for (const c of COMPONENTS) {
    const n = Number(o[c]);
    w[c] = Number.isFinite(n) && n > 0 ? Math.min(n, 1000) : 0;
    total += w[c];
  }
  if (total <= 0) return { ...DEFAULT_WEIGHTS };
  for (const c of COMPONENTS) w[c] = Math.round((w[c] / total) * 1000) / 10;
  return w;
}

export type ComponentRating = { rating: number | null; reason: string; evidence_ids: string[] };
export type ScoreBreakdown = {
  rubric_version: string;
  weights: Weights;
  components: Array<{
    key: Component; label: string; rating: number | null; weight: number;
    effective_weight: number; points: number; reason: string; evidence_ids: string[]; missing: boolean;
  }>;
  score: number;
  missing: Component[];
};

/**
 * rating 0-5 per component (null = no evidence). Missing components are
 * excluded and their weight redistributed, so unverifiable data never counts as 0.
 * Ratings citing only unknown evidence are treated as missing.
 */
export function computeScore(ratings: Partial<Record<Component, ComponentRating>>, weightsIn: unknown, evidence: EvidenceItem[] = []): ScoreBreakdown {
  const weights = normalizeWeights(weightsIn);
  const known = new Map(evidence.map((e) => [e.id, e]));
  const rows = COMPONENTS.map((key) => {
    const r = ratings[key];
    const ids = (r?.evidence_ids ?? []).filter((id) => known.size === 0 || known.has(id));
    const usable = ids.some((id) => known.get(id)?.status !== "no_data") || (known.size === 0 && ids.length > 0);
    let rating = r && typeof r.rating === "number" && Number.isFinite(r.rating) ? Math.max(0, Math.min(5, Math.round(r.rating))) : null;
    // Evidence component is derived from the evidence itself, not the model.
    if (key === "evidence" && evidence.length) {
      const facts = evidence.filter((e) => e.status === "supported_fact").length;
      const infs = evidence.filter((e) => e.status === "evidence_inference").length;
      rating = Math.min(5, Math.round((facts * 1 + infs * 0.4) / Math.max(1, evidence.length) * 5));
    } else if (key !== "fit" && !usable) rating = null;
    return { key, label: RUBRIC[key].label, rating, weight: weights[key], reason: (r?.reason ?? "").slice(0, 300), evidence_ids: ids, missing: rating === null };
  });
  const present = rows.filter((r) => !r.missing);
  const presentWeight = present.reduce((s, r) => s + r.weight, 0);
  const components = rows.map((r) => {
    const eff = r.missing || presentWeight <= 0 ? 0 : (r.weight / presentWeight) * 100;
    return { ...r, effective_weight: Math.round(eff * 10) / 10, points: r.missing ? 0 : Math.round(((r.rating ?? 0) / 5) * eff * 10) / 10 };
  });
  const score = presentWeight <= 0 ? 0 : Math.round(components.reduce((s, c) => s + c.points, 0));
  return { rubric_version: RUBRIC_VERSION, weights, components, score: Math.max(0, Math.min(100, score)), missing: rows.filter((r) => r.missing).map((r) => r.key) };
}

export const priorityFor = (score: number) => (score >= 80 ? "High" : score >= 60 ? "Medium" : "Low");

// P2 independent, reproducible estimates. Unknown inputs contribute no positive evidence.
export type IdealClientBrief = { industry: string; size: string; services: string; location: string };
export type ResearchFactor = { key: string; points: number; maximum: number; reason: string; sources: Array<{ url: string; fetched_at: string; source_date?: string | null }> };
export function computeFitEstimate(brief: IdealClientBrief, company: IdealClientBrief, sources: ResearchFactor["sources"]) {
  const clean = (s: string) => s.trim().toLowerCase();
  const factors: ResearchFactor[] = (["industry", "size", "services", "location"] as const).map(key => {
    const desired = clean(brief[key]), actual = clean(company[key]);
    const criteria = desired.split(/[,;]+/).map(value => value.trim()).filter(Boolean);
    const match = criteria.length > 0 && actual.length > 0 && sources.length > 0 && criteria.some(value => actual.includes(value));
    return { key, points: match ? 25 : 0, maximum: 25, reason: !desired ? "No ideal-client criterion supplied" : !actual || !sources.length ? "Source data unavailable" : match ? "Matches supplied ideal-client criterion" : "No evidenced match", sources: actual ? sources : [] };
  });
  return { score: factors.reduce((sum,f) => sum+f.points,0), factors };
}
export function computeTimingEstimate(signals: Array<{ kind: string; url: string; observed_at: string; source_date: string | null }>, now: string) {
  const factors: ResearchFactor[] = ([{key: "hiring",max:40},{key:"news",max:35},{key:"tool_change",max:25}]).map(({key,max}) => {
    const recent = signals.filter(s => s.kind === key && s.url && (key === "tool_change" || s.source_date)).filter(s => {
      const age = Date.parse(now)-Date.parse(key === "tool_change" ? s.observed_at : s.source_date!);
      return Number.isFinite(age) && age >= 0 && age <= 90*86_400_000;
    });
    return { key, points: recent.length ? max : 0, maximum: max, reason: recent.length ? "Dated signal within 90 days" : "No recent dated evidence (not evidence of no activity)", sources: recent.map(s => ({url:s.url,fetched_at:s.observed_at,source_date:s.source_date})) };
  });
  return { score: factors.reduce((sum,f) => sum+f.points,0), factors };
}
