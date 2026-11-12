import { describe, expect, it } from "vitest";
import { cleanTxtAnswer, normalizePortalDomain, portalTxtName, portalTxtValue } from "../agency-domains";

describe("agency portal domains", () => {
  it("normalizes valid hosts and rejects URLs, IPs and invalid names", () => {
    expect(normalizePortalDomain(" Portal.Agency.com. ")).toBe("portal.agency.com");
    for (const value of ["https://portal.agency.com", "127.0.0.1", "portal", "a..example.com", "bad_domain.example.com"]) expect(() => normalizePortalDomain(value)).toThrow();
  });
  it("builds a stable TXT name/value and parses split DNS strings", () => {
    expect(portalTxtName("portal.agency.com")).toBe("_rover-portal.portal.agency.com");
    expect(portalTxtValue("abc123")).toBe("rover-portal-verification=abc123");
    expect(cleanTxtAnswer('"rover-portal-" "verification=abc123"')).toBe("rover-portal-verification=abc123");
  });
});
