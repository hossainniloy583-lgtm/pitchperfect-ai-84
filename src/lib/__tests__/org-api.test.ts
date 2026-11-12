import { describe, expect, it } from "vitest";
import { apiKeyError, apiKeyExpiry, hashOrgApiKey, newOrgApiKey } from "../org-api";

const grant = { id: "key", orgId: "org-a", spaceId: "space-a", scopes: ["clients"], remaining: 59 };

describe("organization API keys", () => {
  it("issues a high-entropy bearer secret but persists only its SHA-256 hash", async () => {
    const secret = newOrgApiKey();
    expect(secret).toMatch(/^rvr_org_[A-Za-z0-9_-]{43}$/);
    const stored = { key_hash: await hashOrgApiKey(secret) };
    expect(stored.key_hash).toMatch(/^[a-f0-9]{64}$/);
    expect(JSON.stringify(stored)).not.toContain(secret);
  });
  it("enforces resource scope and the optional client restriction", () => {
    expect(apiKeyError(grant, "clients", "space-a")).toBeNull();
    expect(apiKeyError(grant, "prospects")).toBe("forbidden");
    expect(apiKeyError(grant, "clients", "space-b")).toBe("forbidden");
    expect(apiKeyError({ ...grant, spaceId: null }, "clients", "space-b")).toBeNull();
    expect(apiKeyError(grant, "members")).toBe("not_found");
  });
  it("supports bounded expiry and rejects invalid lifetimes", () => {
    expect(apiKeyExpiry()).toBeNull();
    expect(Date.parse(apiKeyExpiry(90)!)).toBeGreaterThan(Date.now());
    expect(() => apiKeyExpiry(0)).toThrow(/between 1 and 365/);
    expect(() => apiKeyExpiry(366)).toThrow(/between 1 and 365/);
  });
});
