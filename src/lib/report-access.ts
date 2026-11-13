import { hasFeature } from "./plans";

/** Free unlocks the first three reports created in the current calendar month, not merely the three newest viewed. */
export function fullReportAnalysisIds(plan: string, analyses: { id: string; created_at: string }[], now = new Date()) {
  if (hasFeature(plan, "full_report")) return new Set(analyses.map((analysis) => analysis.id));
  const period = now.toISOString().slice(0, 7);
  return new Set(analyses
    .filter((analysis) => analysis.created_at.startsWith(period))
    .sort((a, b) => a.created_at.localeCompare(b.created_at) || a.id.localeCompare(b.id))
    .slice(0, 3)
    .map((analysis) => analysis.id));
}
