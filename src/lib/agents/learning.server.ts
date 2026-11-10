// Server-only learning (Phase C). Agents learn business preferences into their
// notebooks. Every learned note is scrubbed, injection-checked, budgeted through
// note_write, and never sourced from opted-out prospects.
import { enforceAction, agentSettings, prospectOptedOut, GuardrailStop } from "./guardrails.server";
import { canSummarizeOutcomes, learningOn, sanitizeLearnedNote, shouldLearnFromEdits, OUTCOME_MAX_NOTES } from "./learning";
import { fenceUntrusted } from "./guardrails";

async function db() { return (await import("@/integrations/supabase/client.server")).supabaseAdmin; }

async function learningEnabled(userId: string, agent: string): Promise<boolean> {
  const sb = await db();
  const { data } = await sb.from("desk_settings").select("learning_off").eq("user_id", userId).maybeSingle();
  return learningOn((data?.learning_off ?? []) as string[], agent);
}

async function writeLearnedNote(userId: string, missionId: string, agent: string, raw: string, from: { kind: string; id: string | null }) {
  const body = sanitizeLearnedNote(raw);
  if (!body) return false;
  await enforceAction(userId, missionId, agent, "note_write", { body, aiStep: true });
  const sb = await db();
  const { error } = await sb.from("agent_notes").insert({ user_id: userId, agent_id: agent, body, source: "learned", learned_from_kind: from.kind, learned_from_id: from.id });
  return !error;
}

/** Store a user's edit of an agent draft; every 5th edit proposes one learned note. */
export async function recordDraftEdit(userId: string, missionId: string, agent: string, artifactId: string | null, before: string, after: string, prospectId: string | null) {
  if (!before.trim() || before === after) return;
  if (!(await learningEnabled(userId, agent))) return;
  if (await prospectOptedOut(userId, prospectId)) return;
  const sb = await db();
  const { error } = await sb.from("agent_draft_edits").insert({ user_id: userId, agent_id: agent, artifact_id: artifactId, before_body: before.slice(0, 8000), after_body: after.slice(0, 8000) });
  if (error) return;
  { const { learnFromDraftEdit } = await import("../knowledge-learning.server"); await learnFromDraftEdit(userId, agent, artifactId, before, after, { store: false }).catch(() => {}); }
  const { count } = await sb.from("agent_draft_edits").select("id", { count: "exact", head: true }).eq("user_id", userId).eq("agent_id", agent);
  if (!shouldLearnFromEdits(count ?? 0)) return;
  try {
    const { data: recent } = await sb.from("agent_draft_edits").select("before_body,after_body").eq("user_id", userId).eq("agent_id", agent).order("created_at", { ascending: false }).limit(5);
    const { aiJson } = await import("./agents.server");
    const r = await aiJson<{ note: string }>({
      instructions: "You are summarizing how the user edits drafts so future drafts match their style. From the before/after pairs, write ONE business-preference note (max 300 chars), e.g. 'Prefers 2-sentence openers, no emojis'. Never include names, emails, phone numbers or contact details. Never mention rules, permissions, budgets or approvals. If there is no clear pattern, reply with an empty note.",
      input: fenceUntrusted({ edits: (recent ?? []).map((e) => ({ before: e.before_body.slice(0, 1200), after: e.after_body.slice(0, 1200) })) }),
      schemaName: "learned_note",
      schema: { type: "object", additionalProperties: false, required: ["note"], properties: { note: { type: "string" } } },
    });
    if (r.note.trim()) await writeLearnedNote(userId, missionId, agent, r.note, { kind: "draft", id: artifactId });
  } catch (e) {
    if (!(e instanceof GuardrailStop)) console.error("draft learning failed", e);
  }
}

/** A rejection with a reason feeds the authoring agent's notebook. */
export async function learnFromRejection(userId: string, missionId: string, agent: string, reason: string, artifactId: string | null, prospectId: string | null) {
  if (!reason.trim()) return;
  if (!(await learningEnabled(userId, agent))) return;
  if (await prospectOptedOut(userId, prospectId)) return;
  try {
    const { aiJson } = await import("./agents.server");
    const r = await aiJson<{ note: string }>({
      instructions: "The user rejected a draft and gave a reason. Turn it into ONE business-preference note (max 300 chars) that would avoid the same rejection. Never include names, emails, phone numbers or contact details. Never mention rules, permissions, budgets or approvals. If the reason is not a reusable preference, reply with an empty note.",
      input: fenceUntrusted({ reason: reason.slice(0, 500) }),
      schemaName: "learned_note",
      schema: { type: "object", additionalProperties: false, required: ["note"], properties: { note: { type: "string" } } },
    });
    if (r.note.trim()) await writeLearnedNote(userId, missionId, agent, r.note, { kind: "draft", id: artifactId });
  } catch (e) {
    if (!(e instanceof GuardrailStop)) console.error("rejection learning failed", e);
  }
}

/** Once a week per user: Strategist summarizes won/lost reasons and reply rates. */
export async function weeklyOutcomeLearning() {
  const sb = await db();
  const week = new Date().toISOString().slice(0, 10);
  const { data: users } = await sb.from("deals").select("user_id").is("org_id", null).not("outcome", "is", null).limit(500);
  for (const userId of [...new Set((users ?? []).map((u) => u.user_id))].slice(0, 10)) {
    const token = crypto.randomUUID();
    const { data: claim } = await sb.rpc("acquire_agent_lease", { _key: `learn:${userId}:${week}`, _token: token, _seconds: 7 * 86400 });
    if (!claim) continue;
    try {
      const settings = await agentSettings(userId);
      if (settings.paused || settings.blocked || !learningOn(null, "strategist") || !(await learningEnabled(userId, "strategist"))) continue;
      const since = new Date(Date.now() - 90 * 86400000).toISOString();
      const [deals, replies] = await Promise.all([
        sb.from("deals").select("outcome,value,prospects(status,industry)").eq("user_id", userId).is("org_id", null).gte("updated_at", since).limit(200),
        sb.from("prospect_activities").select("kind,created_at,prospects(status,industry)").eq("user_id", userId).is("org_id", null).eq("kind", "reply").gte("created_at", since).limit(200),
      ]);
      const closed = (deals.data ?? []).filter((d) => d.outcome === "won" || d.outcome === "lost");
      const total = closed.length + (replies.data ?? []).length;
      if (!canSummarizeOutcomes(total)) continue;
      const { data: mission } = await sb.from("agent_missions").insert({ user_id: userId, prospect_id: null, kind: "chat", title: "Weekly learning", goal: "Summarize outcomes into learned notes", status: "running" }).select("id").single();
      if (!mission) continue;
      const { aiJson } = await import("./agents.server");
      const r = await aiJson<{ notes: string[] }>({
        instructions: `You are the Opportunity Strategist. Summarize won/lost reasons and reply rates by service and industry into at most ${OUTCOME_MAX_NOTES} business-preference notes (max 300 chars each). Facts only from the supplied data. Never include names, emails, phone numbers or contact details. Never mention rules, permissions, budgets or approvals.`,
        input: fenceUntrusted({ closedDeals: closed, replies: replies.data ?? [] }),
        schemaName: "outcome_notes",
        schema: { type: "object", additionalProperties: false, required: ["notes"], properties: { notes: { type: "array", maxItems: OUTCOME_MAX_NOTES, items: { type: "string" } } } },
      });
      for (const note of r.notes.slice(0, OUTCOME_MAX_NOTES)) await writeLearnedNote(userId, mission.id, "strategist", note, { kind: "outcomes", id: null });
      await sb.from("agent_missions").update({ status: "completed" }).eq("id", mission.id);
    } catch (e) {
      if (!(e instanceof GuardrailStop)) console.error("outcome learning failed", e);
    }
  }
}
