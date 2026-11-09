// Rule-based outreach claim verifier. Pure, client-safe.
import type { EvidenceItem } from "./evidence";

export const CLAIM_GATE = true; // set false to stop blocking "mark sent" on failed checks
export type Verdict = "pass" | "flag" | "fail";
export type ClaimIssue = { sentence: string; rule: string; severity: "critical" | "warning"; reason: string; suggestion?: string };
export type ClaimCheck = { verdict: Verdict; issues: ClaimIssue[]; checked_at: string; rounds?: number };

export type ClaimContext = {
  evidence: EvidenceItem[];
  deliverables: string[]; // titles/kinds of saved, approved artifacts (e.g. "mockup", "audit")
  proof: string[]; // user-entered service proof / client names
  verifiedTitles: string[]; // job titles present in sources
  socialFetched: boolean;
};

const ACTION_RULES: Array<{ re: RegExp; needs: RegExp; rule: string; suggestion: string }> = [
  { re: /\b(i|we)('ve| have)?\s+(made|created|built|designed|mocked up|put together|sketched)\b[^.]*\b(mock-?up|concept|visual|design|prototype|wireframe|redesign)\b/i, needs: /mock|concept|visual|design|prototype|wireframe/i, rule: "unproven_deliverable", suggestion: "I could put together a quick concept if that would be useful." },
  { re: /\b(i|we)('ve| have)?\s+(audited|reviewed|analy[sz]ed|tested)\b[^.]*\b(your )?(full|entire|whole|complete)\b/i, needs: /audit/i, rule: "unproven_full_audit", suggestion: "From a quick look at your homepage, …" },
  { re: /\b(i|we)('ve| have)?\s+(recorded|filmed|sent you|attached)\b/i, needs: /video|loom|attach|recording/i, rule: "unproven_attachment", suggestion: "Happy to record a short walkthrough if helpful." },
];
const CLIENT_RE = /\b([Ww]e|I)\s+(work|worked|partner(ed)?)\s+with\s+([A-Z][\w&'.-]*(?:\s+[A-Z][\w&'.-]*)*)/;
const RESULT_RE = /\b(we|i)\s+(helped|grew|increased|doubled|tripled)\b[^.]*\b\d+\s?(%|x|percent)/i;
const SOCIAL_RE = /\b\d[\d,.]*\s?(k|m)?\s+(followers|likes|subscribers|views)\b|\b(engagement rate|posting (frequency|consistently))\b/i;
const TITLE_RE = /\b(as|you're|you are)\s+(the\s+)?(ceo|founder|co-founder|owner|director|head of [a-z]+|marketing manager|cmo|vp [a-z]+)\b/i;

export function splitSentences(text: string) {
  return text.replace(/\s+/g, " ").split(/(?<=[.!?])\s+/).map((s) => s.trim()).filter(Boolean);
}

export function checkClaims(text: string, ctx: ClaimContext): ClaimCheck {
  const issues: ClaimIssue[] = [];
  const delivered = ctx.deliverables.join(" ");
  const proof = ctx.proof.join(" ").toLowerCase();
  const titles = ctx.verifiedTitles.map((t) => t.toLowerCase());
  for (const s of splitSentences(text)) {
    for (const r of ACTION_RULES) {
      if (r.re.test(s) && !r.needs.test(delivered)) issues.push({ sentence: s, rule: r.rule, severity: "critical", reason: "Claims an action or deliverable with no saved artifact to prove it.", suggestion: r.suggestion });
    }
    const client = s.match(CLIENT_RE);
    const clientName = client?.[4]?.replace(/[.'-]+$/, "");
    if (client && clientName && !proof.includes(clientName.toLowerCase())) issues.push({ sentence: s, rule: "unproven_client", severity: "critical", reason: `"${clientName}" is not listed in your service proof.`, suggestion: "Remove the client name or add it to your service proof first." });
    if (RESULT_RE.test(s) && !(s.match(/\d+(?:\.\d+)?/g) ?? []).some((n) => new RegExp(`(^|[^\\d.])${n.replace(".", "\\.")}(?![\\d])`).test(proof))) issues.push({ sentence: s, rule: "unproven_result", severity: "critical", reason: "Quotes a result that isn't in your saved proof.", suggestion: "Describe the approach instead of a number." });
    if (SOCIAL_RE.test(s) && !ctx.socialFetched) issues.push({ sentence: s, rule: "unverified_social", severity: "critical", reason: "Social profile content was not fetched, so metrics can't be stated.", suggestion: "Leave out social metrics." });
    const t = s.match(TITLE_RE);
    if (t && t[3] && !titles.some((x) => x.includes(t[3]!.toLowerCase()))) issues.push({ sentence: s, rule: "unverified_title", severity: "warning", reason: `Job title "${t[3]}" isn't in the sources.`, suggestion: "Drop the title or confirm it." });
  }
  const verdict: Verdict = issues.some((i) => i.severity === "critical") ? "fail" : issues.length ? "flag" : "pass";
  return { verdict, issues, checked_at: new Date().toISOString() };
}

export function sendBlocked(check: ClaimCheck | null | undefined) {
  return CLAIM_GATE && !!check && check.verdict === "fail";
}

export function revisionNote(check: ClaimCheck) {
  return check.issues.map((i) => `- "${i.sentence}" — ${i.reason}${i.suggestion ? ` Use instead: ${i.suggestion}` : ""}`).join("\n");
}
