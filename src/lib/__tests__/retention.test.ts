import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { RETENTION_DEFAULTS, RETENTION_TABLES, validateRetention } from "../retention";

describe("A5a retention rules", () => {
  it("defaults audit to 365 days and enforces its 90-day minimum", () => {
    expect(RETENTION_DEFAULTS.auditDays).toBe(365);
    expect(validateRetention({ auditDays: 90, syncLogDays: 7, notificationDays: 7, reportLinkDays: 1 })).toMatchObject({ auditDays: 90 });
    expect(() => validateRetention({ ...RETENTION_DEFAULTS, auditDays: 89 })).toThrow("90–3650");
  });
  it("allowlists only the four retention targets, never core client data", () => {
    expect(RETENTION_TABLES).toEqual(["org_audit_events", "hubspot_sync_logs", "notifications", "report_links"]);
    for (const core of ["prospects", "deals", "contacts", "outreach_messages", "client_reports"]) expect(RETENTION_TABLES).not.toContain(core);
    const sql = readFileSync("drizzle/migrations/0097_a5a_retention_scoped_test_boundary.sql", "utf8");
    expect(sql.match(/DELETE FROM public\.[a-z_]+/g)).toEqual(["DELETE FROM public.org_audit_events", "DELETE FROM public.hubspot_sync_logs", "DELETE FROM public.notifications", "DELETE FROM public.report_links"]);
    expect(sql).toContain("LIMIT batch");
    expect(sql).toContain("retention.ran");
  });
  it("requires the retention setting and service role for audit deletion", () => {
    const sql = readFileSync("drizzle/migrations/0096_a5a_org_retention.sql", "utf8");
    const guard = sql.slice(sql.indexOf("FUNCTION public.org_audit_immutable_guard"), sql.indexOf("CREATE FUNCTION public.org_retention_command"));
    expect(guard).toContain("current_setting('rover.retention_job',true)");
    expect(guard).toContain("auth.jwt()->>'role','')='service_role'");
    expect(guard).not.toContain("coalesce(auth.jwt()->>'role','')<>'service_role' THEN");
  });
});
