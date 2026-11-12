import { describe, expect, it } from "vitest";
import { canAutoJoinDomain, normalizeAllowedDomains, ssoSessionAllowed } from "../org-sso";

describe("organization SSO policy", () => {
  it("normalizes and bounds allowed email domains", () => {
    expect(normalizeAllowedDomains([" Agency.COM ", "agency.com", "client.example"])).toEqual(["agency.com", "client.example"]);
    expect(() => normalizeAllowedDomains(["not-a-domain"])).toThrow(/Invalid email domain/);
    expect(() => normalizeAllowedDomains(Array.from({ length: 21 }, (_, index) => `d${index}.com`))).toThrow(/At most 20/);
  });
  it("accepts OAuth/SAML methods and blocks password or OTP when required", () => {
    expect(ssoSessionAllowed(false, [{ method: "password" }])).toBe(true);
    expect(ssoSessionAllowed(true, [{ method: "oauth" }])).toBe(true);
    expect(ssoSessionAllowed(true, [{ method: "sso" }])).toBe(true);
    expect(ssoSessionAllowed(true, [{ method: "saml" }])).toBe(true);
    expect(ssoSessionAllowed(true, [{ method: "password" }])).toBe(false);
    expect(ssoSessionAllowed(true, [{ method: "otp" }])).toBe(false);
  });
  it("auto-joins only an exact normalized domain and never a lookalike suffix", () => {
    expect(canAutoJoinDomain(true, ["agency.com"], "Person@Agency.com")).toBe(true);
    expect(canAutoJoinDomain(true, ["agency.com"], "person@agency.com.evil")).toBe(false);
    expect(canAutoJoinDomain(false, ["agency.com"], "person@agency.com")).toBe(false);
  });
});
