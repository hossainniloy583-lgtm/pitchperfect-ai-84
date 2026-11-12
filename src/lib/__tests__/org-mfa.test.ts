import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { mfaBlocked, orgIdFromFunctionInput } from "../org-mfa";

const org = crypto.randomUUID();
describe("organization MFA enforcement", () => {
  it("detects explicit and nested org scopes but leaves personal input unscoped", () => {
    expect(orgIdFromFunctionInput({ orgId: org })).toBe(org);
    expect(orgIdFromFunctionInput({ scope: { orgId: org } })).toBe(org);
    expect(orgIdFromFunctionInput({ prospectId: crypto.randomUUID() })).toBeNull();
    expect(orgIdFromFunctionInput(null)).toBeNull();
  });
  it("blocks required orgs below AAL2 and never blocks optional orgs", () => {
    expect(mfaBlocked(true, "aal1")).toBe(true);
    expect(mfaBlocked(true, "aal2")).toBe(false);
    expect(mfaBlocked(false, "aal1")).toBe(false);
  });
  it("installs the global guard and central RPC/self-lockout checks", () => {
    const start = readFileSync("src/start.ts", "utf8");
    const sql = readFileSync("drizzle/migrations/0092_a5a_enforced_org_mfa.sql", "utf8");
    expect(start).toContain("enforceOrgMfa");
    expect(sql).toContain("public.org_mfa_satisfied(_org)");
    expect(sql).toContain("Enable and verify two-factor authentication before requiring it");
    expect(sql).toContain("auth.jwt()->>'aal','aal1'");
  });
});
