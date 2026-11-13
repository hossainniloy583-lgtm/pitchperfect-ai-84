import { describe, expect, it } from "vitest";
import { agencyBriefDue, agencyBriefPrompt, agencyOverviewPool, clientHealth, defaultUnitCosts, healthRank, rebillingCsv, rebillTotal, suggestedAgencyActions } from "../agency-a2";
import { parseCsv } from "../crm";

const base = { target: 10, meetings: 10, day: 15, daysInMonth: 30, lastActivity: new Date().toISOString(), oldApprovals: 0, credits: [{ kind: "analysis" as const, used: 1, limit: 10 }] };
describe("agency overview response safety", () => {
  const pool = { analyses: 7, reveals: 3, quotas: { analysis: 2000, lead_reveal: null } };
  it("rejects the access-denied RPC response with no pool", () => {
    expect(agencyOverviewPool({ role: null, clients: [], workload: [] })).toBeNull();
  });
  it.each([undefined, null, {}, { role: "owner" }, { role: "owner", pool: {} }, { role: "owner", pool: { ...pool, quotas: undefined } }])("rejects incomplete overview %# without inventing usage", data => {
    expect(agencyOverviewPool(data)).toBeNull();
  });
  it("does not accept stale pool data after access is denied", () => {
    expect(agencyOverviewPool({ role: null, pool })).toBeNull();
  });
  it("preserves actual usage and explicitly unlimited quotas", () => {
    expect(agencyOverviewPool({ role: "owner", pool })).toEqual(pool);
  });
});
describe("agency A2 health rules", () => {
  it.each([
    [{ ...base, target: 20, meetings: 0 }, "Off track", "60%"],
    [{ ...base, target: 12, meetings: 3 }, "At risk", "30%"],
    [{ ...base, lastActivity: new Date(Date.now() - 8 * 86400000).toISOString() }, "At risk", "7 days"],
    [{ ...base, day: 19, credits: [{ kind: "analysis" as const, used: 91, limit: 100 }] }, "At risk", "90%"],
    [{ ...base, oldApprovals: 2 }, "At risk", "48h"],
    [{ ...base }, "On track", ""],
  ])("health %#", (input, health, reason) => {
    const result = clientHealth(input);
    expect(result.health).toBe(health);
    if (reason) expect(result.reasons.join(" ")).toContain(reason);
  });
  it("sorts off track before risk and on track", () => { expect(healthRank("Off track")).toBeLessThan(healthRank("At risk")); expect(healthRank("At risk")).toBeLessThan(healthRank("On track")); });
});

describe("agency A2 billing and brief rules", () => {
  it("defaults each unit cost from plan price divided by quota", () => { expect(defaultUnitCosts("Agency")).toEqual({ analysis: 59 / 2000, lead_reveal: 59 / 5000, outreach: 0 }); });
  it("rebilling CSV has exact quantity × unit totals and safe rows", () => {
    const csv = rebillingCsv([{ period: "2026-11", client: "Fixture, A", kind: "analysis", quantity: 3, unitCost: 0.5, currency: "USD" }]);
    expect(parseCsv(csv)[1]).toEqual(["2026-11", "Fixture, A", "analysis", "3", "0.500000", "1.50", "USD"]);
    expect(rebillTotal({ quantity: 3, unitCost: 0.5 })).toBe(1.5);
  });
  it("brief input allowlists counts/names/reasons and drops contacts and bodies", () => {
    const raw = { name: "Fixture client", health: "At risk" as const, reasons: ["No activity for 7 days"], researched: 2, researchedLast: 1, contacted: 3, contactedLast: 2, replies: 1, repliesLast: 0, meetings: 1, meetingsLast: 0, email: "secret@example.com", body: "SECRET BODY" };
    const prompt = agencyBriefPrompt([raw]);
    expect(prompt).toContain("untrusted_agency_counts"); expect(prompt).toContain("Fixture client");
    expect(prompt).not.toContain("secret@example.com"); expect(prompt).not.toContain("SECRET BODY"); expect(prompt).not.toContain("email");
  });
  it("returns three deterministic suggested actions", () => { expect(suggestedAgencyActions([{ name: "A", health: "At risk", reasons: ["No activity for 7 days"], researched: 1, researchedLast: 0, contacted: 0, contactedLast: 0, replies: 0, repliesLast: 0, meetings: 0, meetingsLast: 0 }])).toHaveLength(3); });
  it("weekly brief is due Monday at or after 08:00 local time", () => { expect(agencyBriefDue(new Date("2026-11-09T08:00:00Z"), "UTC")).toBe(true); expect(agencyBriefDue(new Date("2026-11-10T08:00:00Z"), "UTC")).toBe(false); expect(agencyBriefDue(new Date("2026-11-09T07:59:00Z"), "UTC")).toBe(false); });
});
