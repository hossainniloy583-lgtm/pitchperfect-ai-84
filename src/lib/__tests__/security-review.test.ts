import { describe, expect, it } from "vitest";
import { SECURITY_SUBPROCESSORS, securityControls, type SecurityReview } from "../security-review";

const review: SecurityReview = {
  orgId: "org", orgName: "Fixture agency", generatedAt: "2026-11-12T00:00:00Z",
  staff2fa: true, guest2fa: false, ssoOnlyStaff: true, ssoAutoJoin: false, allowedDomainCount: 2,
  retention: { auditDays: 180, syncLogDays: 30, notificationDays: 45, reportLinkDays: 10 },
  suppressionCount: 4, apiKeyCount: 2, webhookCount: 1, hubspotTokenEncryption: false, telegramConfigured: false,
};

describe("settings-derived security review", () => {
  it("reflects actual MFA, SSO, retention and integration settings", () => {
    const controls = Object.fromEntries(securityControls(review).map(control => [control.name, control]));
    expect(controls["Two-factor authentication"]?.status).toBe("Required for staff");
    expect(controls["Single sign-on"]?.detail).toContain("Google and Microsoft");
    expect(controls["Single sign-on"]?.detail).toContain("SAML SSO available on request");
    expect(controls["Single sign-on"]?.status).toBe("SSO only for staff");
    expect(controls["Audit log"]?.detail).toContain("180 days");
    expect(controls["Data retention"]?.detail).toContain("Core client records are excluded");
    expect(controls["HubSpot tokens"]?.status).toBe("Not configured");
    expect(controls["Telegram alerts"]?.status).toBe("Not configured");
  });

  it("includes hashed API keys, encrypted webhook secrets and redirect SSRF checks", () => {
    const text = securityControls(review).map(control => control.detail).join(" ");
    expect(text).toContain("SHA-256 hashes");
    expect(text).toContain("AES-GCM encrypted");
    expect(text).toContain("SSRF checks apply to delivery and redirects");
    expect(text).toContain("IDs and counts only");
  });

  it("never describes optional integrations as mandatory", () => {
    expect(SECURITY_SUBPROCESSORS.every(item => item.name && item.purpose)).toBe(true);
    expect(SECURITY_SUBPROCESSORS.find(item => item.name === "HubSpot")?.purpose).toContain("Optional");
    expect(SECURITY_SUBPROCESSORS.find(item => item.name === "Telegram")?.purpose).toContain("Optional");
  });
});
