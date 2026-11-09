/**
 * Knowledge K2 "learns from you": draft edits become PROPOSED Voice facts after 3+ similar edits.
 * Nothing is ever confirmed automatically; proposals land in Suggestions for the user to review.
 */
import { LEARN_MIN_EDITS, recurringRemovals, voiceSuggestionFrom } from "./knowledge-context";
import { matchable } from "./knowledge";
import { learningOn, sanitizeLearnedNote } from "./agents/learning";

async function adminDb() { return (await import("@/integrations/supabase/client.server")).supabaseAdmin; }

/** Record an edit (unless already stored) and propose Voice facts for phrases removed in 3+ edits. Returns proposals made. */
export async function learnFromDraftEdit(userId: string, agent: string, artifactId: string | null, before: string, after: string, opts: { store?: boolean; prospectId?: string | null } = {}) {
  if (!before.trim() || before === after) return 0;
  const db = await adminDb();
  // Same guards as agent learning: per-agent learning switch and prospect opt-out.
  const { data: settings } = await db.from("desk_settings").select("learning_off").eq("user_id", userId).maybeSingle();
  if (!learningOn((settings?.learning_off ?? []) as string[], agent)) return 0;
  if (opts.prospectId) { const { prospectOptedOut } = await import("./agents/guardrails.server"); if (await prospectOptedOut(userId, opts.prospectId)) return 0; }
  if (opts.store !== false) {
    const { error } = await db.from("agent_draft_edits").insert({ user_id: userId, agent_id: agent.slice(0, 40), artifact_id: artifactId, before_body: before.slice(0, 8000), after_body: after.slice(0, 8000) });
    if (error) return 0;
  }
  const { data: recent } = await db.from("agent_draft_edits").select("before_body,after_body").eq("user_id", userId).order("created_at", { ascending: false }).limit(30);
  // PII-scrubbed: a phrase that changes under scrubbing (names, emails, phones…) or reads like a rule injection is never proposed.
  const groups = recurringRemovals((recent ?? []).map((e) => ({ before: e.before_body, after: e.after_body })), LEARN_MIN_EDITS)
    .filter((g) => sanitizeLearnedNote(g.phrase) === g.phrase.trim() && g.examples.every((x) => sanitizeLearnedNote(x) === x.trim()));
  if (!groups.length) return 0;
  const { data: existing } = await db.from("business_facts").select("label,status").eq("user_id", userId).eq("section", "voice").neq("status", "forgotten").limit(500);
  const have = new Set((existing ?? []).map((f) => matchable(f.label)));
  const rows = groups.map(voiceSuggestionFrom).filter((s) => !have.has(matchable(s.label))).slice(0, 3);
  if (!rows.length) return 0;
  const { error } = await db.from("business_facts").insert(rows.map((r) => ({ user_id: userId, workspace_id: null, section: r.section, label: r.label, value: r.value, quote: r.quote, source_kind: "learned", source_ref: "draft edits", status: "proposed" })));
  return error ? 0 : rows.length;
}
