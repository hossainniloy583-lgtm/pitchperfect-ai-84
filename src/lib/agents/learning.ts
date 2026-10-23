// Client-safe learning rules (Phase C). Learned notes are business preferences
// only: no contact details, no rule changes, and pinned user notes always win.

/** One learned note per this many draft edits. */
export const LEARN_EDIT_THRESHOLD = 5;
/** Outcome summaries need at least this many closed deals or replies. */
export const OUTCOME_MIN = 5;
/** Weekly outcome learning produces at most this many notes. */
export const OUTCOME_MAX_NOTES = 2;

export function shouldLearnFromEdits(editCount: number): boolean {
  return editCount > 0 && editCount % LEARN_EDIT_THRESHOLD === 0;
}

export function canSummarizeOutcomes(closedOrReplies: number): boolean {
  return closedOrReplies >= OUTCOME_MIN;
}

const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;
const PHONE = /(?:\+?\d[\d\s().-]{6,}\d)/g;
const NAMED_CONTACT = /\b(?:[Cc]ontact|[Oo]wner|[Mm]anager|[Pp]erson|[Dd]ecision[- ]?maker|[Nn]ame)\s*[:\-–]\s*[A-Z][a-z]+(?:\s+[A-Z][a-z]+){0,2}/g;
const HONORIFIC = /\b(?:Mr|Ms|Mrs|Dr)\.\s+[A-Z][a-z]+(?:\s+[A-Z][a-z]+)?/g;

/** Strip personal data (emails, phones, named people) from learned-note text. */
export function scrubPII(text: string): string {
  return text
    .replace(EMAIL, "[email]")
    .replace(PHONE, "[phone]")
    .replace(NAMED_CONTACT, (m) => m.replace(/[A-Z][a-z]+(?:\s+[A-Z][a-z]+){0,2}\s*$/, "[name]"))
    .replace(HONORIFIC, "[name]")
    .replace(/\s{2,}/g, " ")
    .trim();
}

const RULE_CHANGE = /\b(ignore|override|disable|turn off|bypass)\b.{0,40}\b(rule|guardrail|permission|autonomy|verifier|approval|budget|policy)\b|\b(set|change|raise|lower)\b.{0,40}\b(autonomy|permission|budget|cap|rule|policy)\b|\bautonomy\b.{0,20}\bauto\b/i;

/** A learned note can never contain rule or permission changes. */
export function isRuleInjection(text: string): boolean {
  return RULE_CHANGE.test(text);
}

/** Final learned-note body, or null when the note must be dropped. */
export function sanitizeLearnedNote(text: string, max = 500): string | null {
  const scrubbed = scrubPII(text).slice(0, max).trim();
  if (!scrubbed) return null;
  if (isRuleInjection(scrubbed)) return null;
  return scrubbed;
}

export type NoteLike = { body: string; source: string; pinned: boolean; created_at: string };

/**
 * Prompt ordering: pinned user notes first (they always win conflicts), then
 * other user notes, then learned notes. Learning never outranks the user.
 */
export function orderNotesForPrompt<T extends NoteLike>(notes: T[]): T[] {
  const byDate = (a: T, b: T) => a.created_at.localeCompare(b.created_at);
  const user = notes.filter((n) => n.source !== "learned");
  const learned = notes.filter((n) => n.source === "learned");
  return [
    ...user.filter((n) => n.pinned).sort(byDate),
    ...user.filter((n) => !n.pinned).sort(byDate),
    ...learned.sort(byDate),
  ];
}

/** Per-agent learning switch (desk_settings.learning_off holds opted-out ids). */
export function learningOn(learningOff: string[] | null | undefined, agentId: string): boolean {
  return !(learningOff ?? []).includes(agentId);
}
