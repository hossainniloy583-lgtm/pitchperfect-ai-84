import { describe, expect, it } from "vitest";
import { domainCandidates, maskSuppressedEmail, matchSuppression, normalizeSuppressionValue, parseSuppressionCsv } from "../suppression";

const scope = { kind: "client" as const, orgId: "org-a", spaceId: "space-a" };
const entry = (overrides: Record<string, unknown>) => ({ kind: "domain" as const, value_hash: "0".repeat(64), display: "example.com", org_id: "org-a", space_id: null, ...overrides });

describe("A5a suppression rules", () => {
  it("normalizes domains and stores only a masked email display", () => {
    expect(normalizeSuppressionValue("domain", " HTTPS://WWW.Example.COM/path ")).toBe("example.com");
    expect(maskSuppressedEmail(" Alice@Example.com ")).toBe("a***@example.com");
    expect(maskSuppressedEmail("alice@example.com")).not.toContain("alice@");
    expect(() => normalizeSuppressionValue("email", "not-an-email")).toThrow("Invalid suppressed email");
  });

  it("matches exact emails and parent domains, preferring the client reason", () => {
    expect(domainCandidates("person@mail.example.com", null)).toEqual(["mail.example.com", "example.com"]);
    const entries = [entry({}), entry({ kind: "email", value_hash: "a".repeat(64), space_id: "space-a" })];
    expect(matchSuppression(entries, { emailHash: "a".repeat(64) }, scope)).toBe("client list");
    expect(matchSuppression(entries, { domain: "sub.example.com" }, scope)).toBe("org list");
    expect(matchSuppression(entries, { emailHash: "b".repeat(64), domain: "other.test" }, scope)).toBeNull();
    expect(matchSuppression([entry({ org_id: null })], { domain: "example.com" }, { kind: "personal" })).toBe("personal list");
  });

  it("parses header and kind/value CSV forms with concrete normalized entries", () => {
    expect(parseSuppressionCsv("email,domain\nAlice@Example.com,\n,Blocked.Example\n")).toEqual([{ kind: "email", value: "alice@example.com" }, { kind: "domain", value: "blocked.example" }]);
    expect(parseSuppressionCsv('kind,value\nemail,"Bob@Example.com"\ndomain,Example.org')).toEqual([{ kind: "email", value: "bob@example.com" }, { kind: "domain", value: "example.org" }]);
    expect(() => parseSuppressionCsv("kind,value\nphone,123")).toThrow("email or domain");
  });
});
