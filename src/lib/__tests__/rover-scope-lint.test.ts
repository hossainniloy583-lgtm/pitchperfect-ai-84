// Agency A1b lint: every server file that reads or writes a core Rover table must go through the scope helper
// (applyScope / scopedInsertValues / resolveScope / prospectInScope) or be listed below with a one-line reason.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const CORE = ["prospects", "analyses", "outreach_messages", "prospect_notes", "prospect_activities", "deals", "contacts", "leads", "lead_search_jobs", "lead_chats", "offers", "proof_items", "signals", "signal_monitors", "desk_alerts", "verifications", "agent_missions", "agent_tasks", "agent_messages", "agent_artifacts", "import_runs", "agent_routines", "agent_playbooks", "playbook_versions", "client_share_requests", "client_share_items", "client_reports", "client_report_schedules", "report_links", "sender_identities", "hubspot_connections", "hubspot_sync_mappings", "hubspot_sync_logs", "agency_portal_domains", "org_audit_events", "suppression_entries", "org_telegram_links", "org_telegram_link_codes", "org_telegram_notifications", "prospect_saved_views", "prospect_tags", "prospect_custom_field_definitions"];
const TOUCH = new RegExp(`from\\(\\s*["'\`](${CORE.join("|")})["'\`]`);
const HELPER = /\b(applyScope|scopedInsertValues|resolveScope|prospectInScope)\s*[(<]/;

/** file → why it may touch core tables without the helper. Every entry filters explicitly (org_id IS NULL or an id it already scoped). */
export const ALLOWLIST: Record<string, string> = {
  "src/lib/client-playbooks.server.ts": "runtime playbook read is pinned to the already resolved org_id and assigned_space_id, never Personal",
  "src/lib/agents/ai-block.server.ts": "account-level AI pause for the user's own personal missions (org_id IS NULL), service-side",
  "src/lib/agents/learning.server.ts": "weekly learning reads only personal outcomes (org_id IS NULL); client outcomes never feed personal notes",
  "src/lib/agents/workspace-agents.server.ts": "workspace task agents stage approvals on their own workspace mission (not prospect data), already org-checked",
  "src/lib/brain.functions.ts": "Agent Studio busy count over the caller's personal tasks only (org_id IS NULL)",
  "src/lib/channels/telegram.server.ts": "Telegram stays Personal by design; every query filters org_id IS NULL",
  "src/lib/rover-chat.server.ts": "workspace @Rover stages an approval task on its own workspace mission after the ladder/role check",
  "src/lib/workspace-brief.server.ts": "personal brief: personal artifacts (org_id IS NULL) plus client counts per space the recipient can open; counts only, no details",
  "src/lib/hubspot.functions.ts": "every HubSpot settings/read function first calls requireAgencyManager for the exact org and space",
  "src/lib/hubspot-sync.server.ts": "service-side push starts from an atomically claimed org/space and every CRM read is pinned to both",
  "src/lib/hubspot-oauth.server.ts": "OAuth state and disconnect are service-only and pinned to the verified state or manager-checked exact space",
  "src/lib/agency-domains.functions.ts": "every settings mutation calls owner/admin orgGuard; host branding returns only verified public branding",
  "src/lib/agency-domains.server.ts": "domain verification and host branding are pinned to one exact org and verified hostname",
  "src/lib/audit.functions.ts": "owner/admin role check precedes exact-org audit filters; exports record only row counts",
  "src/lib/suppression.server.ts": "service-only matcher pins Personal to caller and client lookups to org-wide plus exactly one space",
  "src/lib/org-api.server.ts": "hashed API grant supplies the exact org and optional client filter before every read-only query",
  "src/lib/approval-chain.functions.ts": "approval RPC authorizes the exact row before its org/space is read solely to queue an ID-only event",
  "src/lib/developer.functions.ts": "owner/admin role checks precede exact-org audit writes; no prospect or client content is read",
  "src/lib/org-telegram.functions.ts": "owner/admin checks precede exact-org service-only Telegram settings; chat identifiers never leave the server",
  "src/lib/org-telegram.server.ts": "bounded service delivery joins each alert to its exact org/link and sends static body-free copy only",
  "src/lib/security-review.functions.ts": "owner/admin checks precede exact-org settings and count-only security summary reads; no client content is returned",
  "src/lib/inbox.server.ts": "body-free notice previews load only notification subject IDs through the recipient's caller-RLS client",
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
