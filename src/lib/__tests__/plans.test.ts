import { describe, expect, it } from "vitest";
import { PLAN_QUOTAS, OUTREACH_LIMITS, TIERS, quotaFor, resolveTier } from "../plans";
import { PLANS } from "../prospectiq";

const now = "2026-10-13T12:00:00.000Z";

describe("resolveTier", () => {
  it("uses the subscription when nothing else applies", () => {
    expect(resolveTier({ billed: "Pro", isAdmin: false, override: null, nowIso: now })).toMatchObject({ tier: "Pro", source: "subscription" });
  });
  it("admins get Agency, disclosed as admin test access", () => {
    expect(resolveTier({ billed: "Free", isAdmin: true, override: null, nowIso: now })).toMatchObject({ tier: "Agency", billed: "Free", source: "admin" });
  });
  it("active override upgrades with reason and expiry; expired override is ignored", () => {
    const o = { tier: "Starter", reason: "Trial", expires_at: "2026-10-20T00:00:00.000Z" };
    expect(resolveTier({ billed: "Free", isAdmin: false, override: o, nowIso: now })).toMatchObject({ tier: "Starter", source: "override", reason: "Trial" });
    expect(resolveTier({ billed: "Free", isAdmin: false, override: { ...o, expires_at: "2026-10-01T00:00:00.000Z" }, nowIso: now }).tier).toBe("Free");
  });
  it("an override never downgrades a paid plan", () => {
    const o = { tier: "Starter", reason: "x", expires_at: "2027-01-01T00:00:00.000Z" };
    expect(resolveTier({ billed: "Pro", isAdmin: false, override: o, nowIso: now })).toMatchObject({ tier: "Pro", source: "subscription" });
  });
  it("downgrade/upgrade changes quotas immediately", () => {
    expect(quotaFor("Agency", "analysis")).toBe(2000);
    expect(quotaFor("Free", "analysis")).toBe(10);
    expect(quotaFor("unknown", "lead_reveal")).toBe(50);
  });
});

describe("one source of truth", () => {
  it("pricing cards match enforced analysis quotas", () => {
    for (const p of PLANS) {
      const tier = TIERS.find((t) => t === p.name);
      if (tier && typeof (p as { limit?: number }).limit === "number") expect((p as { limit: number }).limit).toBe(PLAN_QUOTAS[tier].analysis);
    }
  });
  it("outreach limits match quotas", () => {
    expect(OUTREACH_LIMITS["Free"]).toBe(PLAN_QUOTAS.Free.outreach);
    expect(OUTREACH_LIMITS["Starter"]).toBe(PLAN_QUOTAS.Starter.outreach);
  });
});
