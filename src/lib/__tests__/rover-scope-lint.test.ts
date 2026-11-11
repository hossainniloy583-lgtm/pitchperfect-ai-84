// Agency A1b lint: every server file that reads or writes a core Rover table must go through the scope helper
// (applyScope / scopedInsertValues / resolveScope / prospectInScope) or be listed below with a one-line reason.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const CORE = ["prospects", "analyses", "outreach_messages", "prospect_notes", "prospect_activities", "deals", "contacts", "leads", "lead_search_jobs", "lead_chats", "offers", "proof_items", "signals", "signal_monitors", "desk_alerts", "verifications", "agent_missions", "agent_tasks", "agent_messages", "agent_artifacts", "import_runs", "agent_routines"];
const TOUCH = new RegExp(`from\\(\\s*["'\`](${CORE.join("|")})["'\`]`);
const HELPER = /\b(applyScope|scopedInsertValues|resolveScope|prospectInScope)\s*[(<]/;

/** file → why it may touch core tables without the helper. Every entry filters explicitly (org_id IS NULL or an id it already scoped). */
export const ALLOWLIST: Record<string, string> = {
  "src/lib/agents/ai-block.server.ts": "account-level AI pause for the user's own personal missions (org_id IS NULL), service-side",
  "src/lib/agents/learning.server.ts": "weekly learning reads only personal outcomes (org_id IS NULL); client outcomes never feed personal notes",
  "src/lib/agents/workspace-agents.server.ts": "workspace task agents stage approvals on their own workspace mission (not prospect data), already org-checked",
  "src/lib/brain.functions.ts": "Agent Studio busy count over the caller's personal tasks only (org_id IS NULL)",
  "src/lib/channels/telegram.server.ts": "Telegram stays Personal by design; every query filters org_id IS NULL",
  "src/lib/rover-chat.server.ts": "workspace @Rover stages an approval task on its own workspace mission after the ladder/role check",
  "src/lib/playbooks.functions.ts": "TODO A1b: save-as-playbook reads a personal mission only (org_id IS NULL)",
  "src/lib/team.functions.ts": "TODO A1b: Team HQ lists personal missions only (org_id IS NULL)",
  "src/lib/workspace-brief.server.ts": "TODO A1b: personal brief counts personal approvals only (org_id IS NULL)",
  "src/lib/dashboard.functions.ts": "TODO A1b: Dashboard shows personal numbers only (org_id IS NULL)",
  "src/lib/offers.functions.ts": "TODO A1b: Offers editor edits personal offers only (org_id IS NULL)",
  "src/lib/routines.functions.ts": "TODO A1b: routines are created personal-only; reads are owner-filtered",
  "src/lib/routines.server.ts": "TODO A1b: service runner; prospect/brief reads filter org_id IS NULL, routines are personal-only",
};

function walk(dir: string, out: string[] = []): string[] {
  for (const n of readdirSync(dir)) {
    const p = join(dir, n);
    if (statSync(p).isDirectory()) { if (n !== "integrations" && n !== "__tests__") walk(p, out); }
    else if (/\.(server|functions)\.ts$/.test(n) || (p.includes("routes/api") && p.endsWith(".ts"))) out.push(p);
  }
  return out;
}

describe("rover scope lint", () => {
  const files = walk("src").filter((f) => !f.endsWith(".test.ts"));
  const touching = files.filter((f) => TOUCH.test(readFileSync(f, "utf8")));

  it("every server file touching a core table uses the scope helper or has an allowlist reason", () => {
    const bad = touching.filter((f) => !HELPER.test(readFileSync(f, "utf8")) && !ALLOWLIST[f]);
    expect(bad).toEqual([]);
  });

  it("allowlist entries are real, still needed and explained", () => {
    for (const [f, why] of Object.entries(ALLOWLIST)) {
      expect(touching, f).toContain(f);
      expect(HELPER.test(readFileSync(f, "utf8")), `${f} now uses the helper: remove it from the allowlist`).toBe(false);
      expect(why.length).toBeGreaterThan(20);
    }
  });
});
