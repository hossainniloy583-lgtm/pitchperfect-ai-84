import type { ScoreBreakdown } from "@/lib/scoring";
import type { EvidenceItem } from "@/lib/evidence";
import { STATUS_LABEL, freshness } from "@/lib/evidence";
import type { ClaimCheck } from "@/lib/claim-check";

export function ScoreReasons({ breakdown, evidence }: { breakdown: ScoreBreakdown; evidence: EvidenceItem[] }) {
  const byId = new Map(evidence.map((e) => [e.id, e]));
  return (
    <div className="mt-4">
      <div className="flex items-baseline justify-between">
        <h3 className="text-sm font-semibold">How this score was built</h3>
        <span className="text-xs text-muted-foreground">Rubric {breakdown.rubric_version}</span>
      </div>
      <div className="mt-2 grid gap-2 sm:grid-cols-2 lg:grid-cols-5">
        {breakdown.components.map((c) => (
          <div key={c.key} className="rounded-lg border border-border p-3 text-sm">
            <div className="flex items-center justify-between">
              <span className="font-medium">{c.label}</span>
              <span className="text-xs text-muted-foreground">{c.weight}%</span>
            </div>
            {c.missing ? (
              <p className="mt-1 text-xs text-muted-foreground">Missing evidence — not counted against the prospect.</p>
            ) : (
              <>
                <p className="mt-1 text-lg font-semibold">{c.rating}/5 <span className="text-xs font-normal text-muted-foreground">· {c.points} pts</span></p>
                {c.reason && <p className="mt-1 text-xs text-muted-foreground">{c.reason}</p>}
                {c.evidence_ids.length > 0 && (
                  <p className="mt-1 text-[11px] text-muted-foreground">
                    Based on: {c.evidence_ids.map((id) => byId.get(id)?.text?.slice(0, 50) ?? id).join("; ")}
                  </p>
                )}
              </>
            )}
          </div>
        ))}
      </div>
      {breakdown.missing.length > 0 && (
        <p className="mt-2 text-xs text-muted-foreground">Weight from missing parts was shared across the parts with evidence.</p>
      )}
    </div>
  );
}

export function EvidenceMeta({ item }: { item: EvidenceItem }) {
  const f = freshness(item.fetched_at);
  return (
    <span className="mt-1 block text-xs text-muted-foreground">
      {STATUS_LABEL[item.status]} · {item.confidence} confidence
      {item.fetched_at && <> · Captured {new Date(item.fetched_at).toLocaleDateString()} ({f})</>}
      {item.url && <> · <a href={item.url} target="_blank" rel="noreferrer" className="underline">{item.publisher ?? "Source"}</a></>}
      {item.excerpt && <span className="mt-1 block border-l-2 border-border pl-2 italic">“{item.excerpt}”</span>}
      {item.downgraded && <span className="block text-warning">Downgraded: {item.downgraded}</span>}
    </span>
  );
}

export function ClaimCheckNote({ check }: { check: ClaimCheck | null | undefined }) {
  if (!check) return null;
  if (check.verdict === "pass") return <p className="mt-2 text-xs text-success">Claim check passed — every claim ties to evidence or is phrased as an offer.</p>;
  return (
    <div className={`mt-2 rounded-lg border p-3 text-xs ${check.verdict === "fail" ? "border-destructive/40 text-destructive" : "border-warning/40 text-warning"}`}>
      <p className="font-medium">{check.verdict === "fail" ? "Can't be sent yet — unsupported claims:" : "Review before sending:"}</p>
      <ul className="mt-1 space-y-1">
        {check.issues.map((i, n) => (
          <li key={n}>“{i.sentence}” — {i.reason}{i.suggestion && <span className="text-muted-foreground"> Try: {i.suggestion}</span>}</li>
        ))}
      </ul>
    </div>
  );
}
