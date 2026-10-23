// Verifier Court pure rules. Client-safe; the server is the only writer.
import { splitSentences, type ClaimIssue } from "../claim-check";
import { BUILTIN_RULES } from "./rules";
import { excerptInSource, type EvidenceItem } from "../evidence";

export const SOURCE_KINDS = ["mission_artifact", "outreach_message", "routine_output", "playbook_output", "proposal", "action_approval"] as const;
export type SourceKind = (typeof SOURCE_KINDS)[number];
export type CourtVerdict = "pass" | "pass_with_warnings" | "revision_required" | "insufficient_evidence";
export type Severity = "critical" | "warning" | "info";
export type Finding = { sentence_index: number | null; sentence: string; rule: string; severity: Severity; reason: string; suggestion: string | null; evidence_ids: string[]; origin: "rule" | "ai"; resolved?: "open" | "fixed" | "overruled" };
export type SentenceSupport = { index: number; text: string; evidence_ids: string[]; tone: "supported" | "inference" | "unsupported" | "neutral" };

export const MAX_SEND_BACK_ROUNDS = 2;
export const OVERRULE_MIN_CHARS = 10;
const VERDICT_RANK: Record<CourtVerdict, number> = { pass: 0, pass_with_warnings: 1, insufficient_evidence: 2, revision_required: 3 };

export const SOURCE_LABEL: Record<SourceKind, string> = {
  mission_artifact: "Mission", outreach_message: "Outreach", routine_output: "Routine", playbook_output: "Playbook", proposal: "Proposal", action_approval: "Approval",
};

export const RULE_LABEL: Record<string, string> = {
  unproven_deliverable: "Claims a deliverable that doesn't exist",
  unproven_full_audit: "Claims a full audit that wasn't done",
  unproven_attachment: "Mentions an attachment or recording that doesn't exist",
  unproven_client: "Names a client not in your proof",
  unproven_result: "Quotes a result not in your proof",
  unverified_social: "States social metrics Rover never fetched",
  unverified_title: "Uses a job title not found in sources",
  ai_unsupported: "Verifier: claim not backed by evidence",
  ai_inference_as_fact: "Verifier: inference stated as fact",
  ai_other: "Verifier note",
};
export const ruleLabel = (rule: string) => RULE_LABEL[rule] ?? BUILTIN_RULES.find((r) => r.id === rule)?.name ?? (rule.startsWith("custom:") ? "Your custom rule" : rule.replace(/_/g, " "));

/** sha256 hex of the exact checked body (Web Crypto works in browser, Node and Workers). */
export async function bodyHash(body: string) {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(body));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export function sentencesOf(body: string) { return splitSentences(body); }

/** Map deterministic claim issues to sentence indexes. */
export function ruleFindings(issues: ClaimIssue[], sentences: string[]): Finding[] {
  return issues.map((i) => {
    const idx = sentences.findIndex((s) => s === i.sentence);
    return { sentence_index: idx >= 0 ? idx : null, sentence: i.sentence, rule: i.rule, severity: i.severity, reason: i.reason, suggestion: i.suggestion ?? null, evidence_ids: [], origin: "rule" as const };
  });
}

const STOP = new Set("the a an and or but of to in on for with your you our we i is are was be this that it at by from as can could would will have has just really".split(" "));
const words = (s: string) => new Set(s.toLowerCase().replace(/[^a-z0-9\s]/g, " ").split(/\s+/).filter((w) => w.length > 3 && !STOP.has(w)));

/** Keyword/entity overlap: a sentence is linked to evidence sharing ≥2 meaningful words (or one capitalised entity). */
export function matchEvidence(sentence: string, evidence: EvidenceItem[]): string[] {
  const sw = words(sentence);
  const entities = (sentence.match(/\b[A-Z][a-zA-Z]{2,}\b/g) ?? []).slice(1).map((e) => e.toLowerCase());
  return evidence.filter((e) => e.status !== "no_data").filter((e) => {
    const ew = words(`${e.text} ${e.excerpt ?? ""}`);
    let n = 0; for (const w of sw) if (ew.has(w)) n++;
    return n >= 2 || entities.some((x) => ew.has(x));
  }).map((e) => e.id).slice(0, 5);
}

/** AI pass may only return evidence ids that exist; anything else is dropped. */
export function sanitizeAiEvidence(raw: unknown, known: Set<string>): Record<number, string[]> {
  const out: Record<number, string[]> = {};
  if (!raw || typeof raw !== "object") return out;
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    const i = Number(k);
    if (!Number.isInteger(i) || i < 0 || !Array.isArray(v)) continue;
    const ids = v.filter((x): x is string => typeof x === "string" && known.has(x)).slice(0, 5);
    if (ids.length) out[i] = ids;
  }
  return out;
}

/** AI findings are additive only: they can never remove, downgrade or duplicate a rule finding, and are capped at warning unless critical. */
export function mergeFindings(rule: Finding[], ai: Finding[]): Finding[] {
  const key = (f: Finding) => `${f.sentence_index}:${f.rule}`;
  const seen = new Set(rule.map(key));
  const extra = ai.filter((f) => !seen.has(key(f))).map((f) => ({ ...f, origin: "ai" as const }));
  return [...rule.map((f) => ({ ...f, origin: "rule" as const })), ...extra];
}

/** Rule criticals force revision_required; the AI verdict can only make things stricter. */
export function computeVerdict(findings: Finding[], aiVerdict?: CourtVerdict | null): CourtVerdict {
  const open = findings.filter((f) => f.resolved !== "overruled" && f.resolved !== "fixed");
  let v: CourtVerdict = open.some((f) => f.severity === "critical") ? "revision_required" : open.some((f) => f.severity === "warning") ? "pass_with_warnings" : "pass";
  if (aiVerdict && VERDICT_RANK[aiVerdict] > VERDICT_RANK[v]) v = aiVerdict;
  return v;
}

export function mapAiVerdict(v: string | null | undefined): CourtVerdict | null {
  return v === "PASS" ? "pass" : v === "PASS WITH WARNINGS" ? "pass_with_warnings" : v === "REVISION REQUIRED" ? "revision_required" : v === "INSUFFICIENT EVIDENCE" ? "insufficient_evidence" : null;
}

export function sentenceSupport(sentences: string[], findings: Finding[], evidenceBySentence: Record<number, string[]>, evidence: EvidenceItem[]): SentenceSupport[] {
  const byId = new Map(evidence.map((e) => [e.id, e]));
  return sentences.map((text, index) => {
    const fs = findings.filter((f) => f.sentence_index === index && f.resolved !== "fixed");
    const ids = evidenceBySentence[index] ?? [];
    const tone: SentenceSupport["tone"] = fs.some((f) => f.severity === "critical" && f.resolved !== "overruled") ? "unsupported"
      : fs.some((f) => f.severity === "warning" && f.resolved !== "overruled") || ids.some((id) => byId.get(id)?.status === "evidence_inference") ? "inference"
      : ids.length ? "supported" : "neutral";
    return { index, text, evidence_ids: ids, tone };
  });
}

export type ApprovalGate = { allowed: boolean; reason: string };
/** Server-enforced approval gate. */
export function canApproveCase(v: { verdict: string; body_hash: string; status: string; kind?: string }, findings: { severity: string; resolved?: string | null }[], currentHash: string): ApprovalGate {
  if (v.status !== "pending") return { allowed: false, reason: "This case was already decided." };
  if (v.body_hash !== currentHash) return { allowed: false, reason: "The draft changed after it was checked. Re-check it first." };
  if (findings.some((f) => f.severity === "critical" && (f.resolved ?? "open") === "open")) return { allowed: false, reason: "Fix every critical finding first." };
  if (v.verdict === "revision_required") return { allowed: false, reason: "The Verifier requires a revision." };
  if (v.verdict === "insufficient_evidence") return { allowed: false, reason: "There isn't enough evidence to approve this." };
  return { allowed: true, reason: "ok" };
}

export function canOverrule(f: { severity: string }, reason: string): ApprovalGate {
  if (f.severity === "critical") return { allowed: false, reason: "Critical findings can't be overruled. Edit the sentence instead." };
  if (reason.trim().length < OVERRULE_MIN_CHARS) return { allowed: false, reason: `Give a reason of at least ${OVERRULE_MIN_CHARS} characters.` };
  return { allowed: true, reason: "ok" };
}

export function sendBackDecision(rounds: number): { action: "revise" | "escalate" } {
  return rounds >= MAX_SEND_BACK_ROUNDS ? { action: "escalate" } : { action: "revise" };
}

/** Mark-sent gate: latest verification must match the exact body hash and be approvable or approved. */
export function sendGate(latest: { verdict: string; body_hash: string; status: string } | null, findings: { severity: string; resolved?: string | null }[], currentHash: string): ApprovalGate {
  if (!latest) return { allowed: false, reason: "This draft hasn't been checked yet." };
  if (latest.body_hash !== currentHash) return { allowed: false, reason: "The draft changed after it was checked. Re-check it first." };
  if (latest.status !== "approved" && latest.status !== "pending") return { allowed: false, reason: "This draft was rejected or sent back." };
  // Even an approved case is re-gated on its findings and verdict.
  return canApproveCase({ ...latest, status: "pending" }, findings, currentHash);
}

export function caseLinks(c: { prospect_id: string | null; mission_id: string | null; source_kind: SourceKind }) {
  const links: { label: string; to: string; params: Record<string, string> }[] = [];
  if (c.mission_id && c.prospect_id) links.push({ label: "Open in mission", to: "/prospects/$id/agents/$missionId", params: { id: c.prospect_id, missionId: c.mission_id } });
  else if (c.mission_id) links.push({ label: "Open in Team HQ", to: "/team", params: {} });
  if (c.prospect_id) links.push({ label: "Open prospect", to: "/prospects/$id", params: { id: c.prospect_id } });
  return links;
}

export type DocketFilter = "needs_you" | "failed" | "warnings" | "auto_passed" | "decided";
export type DocketRow = { id: string; verdict: CourtVerdict; status: string; criticals: number; warnings: number; checked_at: string; title: string; prospect: string | null };
export function filterDocket<T extends DocketRow>(rows: T[], filter: DocketFilter, q = ""): T[] {
  const s = q.trim().toLowerCase();
  return rows.filter((r) => {
    if (s && !`${r.title} ${r.prospect ?? ""}`.toLowerCase().includes(s)) return false;
    if (filter === "decided") return r.status !== "pending";
    if (r.status !== "pending") return false;
    if (filter === "failed") return r.verdict === "revision_required" || r.verdict === "insufficient_evidence";
    if (filter === "warnings") return r.verdict === "pass_with_warnings";
    if (filter === "auto_passed") return r.verdict === "pass";
    return true;
  }).sort((a, b) => b.criticals - a.criticals || b.warnings - a.warnings || a.checked_at.localeCompare(b.checked_at));
}

/** Refresh capture dates from a new site snapshot. Excerpts still on the page are re-confirmed; missing ones are downgraded. */
export function refreshEvidence(items: EvidenceItem[], pageText: string, fetchedAt: string): EvidenceItem[] {
  return items.map((e) => {
    if (e.excerpt) return excerptInSource(e.excerpt, pageText) ? { ...e, fetched_at: fetchedAt } : e.status === "supported_fact" ? { ...e, status: "evidence_inference" as const, downgraded: "Not found on the latest capture", confidence: "Low" as const } : e;
    return e.url ? { ...e, fetched_at: fetchedAt } : e;
  });
}
