import type { SupabaseClient } from "@supabase/supabase-js";

export const BRAIN_SECTIONS = [
  "identity", "goals", "services", "ideal_client", "disqualifiers", "do_not_contact", "proof", "tone", "sales_process", "approvals",
  "faq", "objections", "voice",
] as const;

/**
 * Compatibility wrapper: confirmed facts (company + the prospect's own client) in the old shape.
 * New code should call getKnowledgeContext (knowledge-context.server.ts), which this delegates to.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function retrieveBrain(db: SupabaseClient<any>, userId: string, workspaceId: string | null) {
  const { getKnowledgeContext } = await import("./knowledge-context.server");
  const ctx = await getKnowledgeContext({ userId, workspaceId, task: "agent", query: "", db, budget: 100_000 });
  return ctx.facts.slice(0, 120).map((f) => ({ section: f.section, label: f.label, value: String(f.value).slice(0, 600), scope: f.workspace_id ? "this client" : "company", source: "confirmed" }));
}
