import { describe, expect, it } from "vitest";
import { identityInScope, identitySendBlock, senderDomain } from "../sender-identities";

const identity = { user_id: "owner", org_id: "org-a", space_id: "space-a" };

describe("A4b sender identities", () => {
  it("matches only the exact client or the owner's Personal scope", () => {
    expect(identityInScope(identity, { kind: "client", orgId: "org-a", spaceId: "space-a" }, "member")).toBe(true);
    expect(identityInScope(identity, { kind: "client", orgId: "org-a", spaceId: "space-b" }, "member")).toBe(false);
    expect(identityInScope(identity, { kind: "personal" }, "owner")).toBe(false);
    expect(identityInScope({ ...identity, org_id: null, space_id: null }, { kind: "personal" }, "owner")).toBe(true);
    expect(identityInScope({ ...identity, org_id: null, space_id: null }, { kind: "client", orgId: "org-a", spaceId: "space-a" }, "owner")).toBe(false);
  });

  it("blocks unverified domains and enforces the concrete per-identity cap", () => {
    expect(identitySendBlock({ domain_verified: false, daily_send_cap: 2 }, 0)).toMatch(/not verified/);
    expect(identitySendBlock({ domain_verified: true, daily_send_cap: 2 }, 2)).toBe("This sender identity has reached its daily cap of 2.");
    expect(identitySendBlock({ domain_verified: true, daily_send_cap: 2 }, 1)).toBeNull();
  });

  it("normalizes the sender domain for verification display", () => {
    expect(senderDomain(" Sender@Agency.Example ")).toBe("agency.example");
  });
});
