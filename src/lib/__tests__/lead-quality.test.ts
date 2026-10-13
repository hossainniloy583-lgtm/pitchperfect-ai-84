import { describe, expect, it } from "vitest";
import { checkEmail, companyKey, contactChance, dedupeBatch, deriveStatus, effectiveStatus, isGenericInbox, isValidHttpUrl, normalizeDomain, normalizePhone } from "../lead-quality";

describe("identity", () => {
  it("normalizes domains", () => {
    expect(normalizeDomain("https://www.Smile.co.uk/about")).toBe("smile.co.uk");
    expect(normalizeDomain("not a domain")).toBeNull();
    expect(normalizeDomain(null)).toBeNull();
  });
  it("same company with legal suffix variants merges when no domain", () => {
    expect(companyKey({ company_name: "Smile Dental Ltd", city: "Leeds" })).toBe(companyKey({ company_name: "smile dental", city: "Leeds" }));
  });
  it("franchise branches in different cities stay separate", () => {
    expect(companyKey({ company_name: "Smile Dental", city: "Leeds" })).not.toBe(companyKey({ company_name: "Smile Dental", city: "York" }));
  });
  it("same name, different domains stay separate; same domain merges", () => {
    expect(companyKey({ company_name: "Acme", company_domain: "acme.com" })).not.toBe(companyKey({ company_name: "Acme", company_domain: "acme.co.uk" }));
    expect(companyKey({ company_name: "Acme Inc", company_website: "https://www.acme.com" })).toBe(companyKey({ company_name: "ACME", company_domain: "acme.com" }));
  });
  it("batch dedup keeps the row with a person", () => {
    const out = dedupeBatch([
      { company_name: "Smile Dental", company_domain: "smile.com" },
      { company_name: "Smile Dental Ltd", company_website: "https://smile.com", first_name: "Ana" },
      { company_name: "Other", city: "Leeds" },
    ]);
    expect(out).toHaveLength(2);
    expect(out.find((r) => r.company_key === "d:smile.com")?.first_name).toBe("Ana");
  });
});

describe("validation", () => {
  it("phones", () => {
    expect(normalizePhone("+44 (0)113 496 0000")).toBe("+4401134960000");
    expect(normalizePhone("123")).toBeNull();
    expect(normalizePhone("0000000000")).toBeNull();
    expect(normalizePhone("call us")).toBeNull();
  });
  it("urls", () => {
    expect(isValidHttpUrl("https://example.com/x")).toBe(true);
    expect(isValidHttpUrl("javascript:alert(1)")).toBe(false);
    expect(isValidHttpUrl("")).toBe(false);
  });
});

describe("contact checks — no invented contacts", () => {
  it("rejects an email unrelated to the company with no source", () => {
    expect(checkEmail("john@random.com", { companyDomain: "smile.com" }).accept).toBe(false);
  });
  it("rejects null and malformed emails", () => {
    expect(checkEmail(null, { companyDomain: "smile.com" }).accept).toBe(false);
    expect(checkEmail("not-an-email", { companyDomain: "smile.com" }).accept).toBe(false);
  });
  it("accepts company-domain email, never as verified without provider", () => {
    const c = checkEmail("info@smile.com", { companyDomain: "smile.com", sourceUrl: "https://smile.com/contact" });
    expect(c.accept).toBe(true);
    expect(c.confidence).not.toBe("high");
    expect(isGenericInbox("info@smile.com")).toBe(true);
  });
  it("only provider-verified is high confidence", () => {
    expect(checkEmail("ana@smile.com", { companyDomain: "smile.com", providerVerified: true }).confidence).toBe("high");
  });
});

describe("status", () => {
  it("derives statuses", () => {
    expect(deriveStatus({})).toBe("company_found");
    expect(deriveStatus({ first_name: "Ana" })).toBe("decision_maker_found");
    expect(deriveStatus({ revealed: true, email: "a@b.com" })).toBe("contact_public_unverified");
    expect(deriveStatus({ revealed: true, email: "a@b.com", email_status: "verified" })).toBe("contact_verified");
    expect(deriveStatus({ attempted: true })).toBe("contact_unavailable");
  });
  it("marks old contacts stale", () => {
    const now = Date.parse("2026-10-13T00:00:00Z");
    expect(effectiveStatus({ candidate_status: "contact_verified", last_checked_at: "2026-01-01T00:00:00Z" }, now)).toBe("stale");
    expect(effectiveStatus({ candidate_status: "contact_verified", last_checked_at: "2026-10-01T00:00:00Z" }, now)).toBe("contact_verified");
  });
  it("chance preview is honest without a website", () => {
    expect(contactChance({ source: "web" }).level).toBe("low");
    expect(contactChance({ source: "apollo", first_name: "Ana" }).level).toBe("high");
  });
});
