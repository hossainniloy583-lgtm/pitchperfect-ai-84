import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { auditRowsToCsv } from "../org-audit";

const sql = readFileSync("drizzle/migrations/0093_a5a_org_audit_log.sql", "utf8");
describe("organization audit", () => {
  it("escapes CSV cells and spreadsheet formulas", () => {
    const csv = auditRowsToCsv([{ created_at: "2026-11-12T00:00:00Z", actor_id: "=formula", action: 'said "hello"', target_type: "member", target_id: null, space_id: null, metadata: { rows: 2 } }]);
    expect(csv).toContain("\"'=formula\"");
    expect(csv).toContain("\"said \"\"hello\"\"\"");
    expect(csv).toContain("\"{\"\"rows\"\":2}\"");
  });
  it("captures every required action family without content columns", () => {
    for (const table of ["members", "spaces", "space_members", "prospects", "agent_playbooks", "client_approval_settings", "client_guardrails", "client_service_targets", "sender_identities", "hubspot_connections", "hubspot_sync_logs", "agency_portal_domains", "report_links", "client_reports", "org_settings"]) expect(sql).toContain(`'${table}'`);
    expect(sql).toContain("audit.exported");
    expect(sql).toContain("BEFORE UPDATE OR DELETE");
    for (const forbidden of ["body", "draft", "note", "email", "content"]) expect(sql.toLowerCase()).not.toContain(`j->>'${forbidden}'`);
  });
});
