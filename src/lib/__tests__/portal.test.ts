import { describe, it, expect } from "vitest";
import { guestOnly, validDecision, portalFunctionAllowed } from "../portal";

describe("client portal rules", () => {
  it("guest-only accounts go to portal; solo and staff accounts do not", () => {
    expect(guestOnly([{ role: "guest" }])).toBe(true);
    expect(guestOnly([])).toBe(false);
    expect(guestOnly([{ role: "member" }])).toBe(false);
  });
  it("reject requires a nonempty comment of at most 2000 characters", () => {
    expect(validDecision("rejected", " ")).toBe(false);
    expect(validDecision("rejected", "Please revise")).toBe(true);
    expect(validDecision("rejected", "x".repeat(2001))).toBe(false);
    expect(validDecision("approved", "")).toBe(true);
  });
  it("guests can call only portal endpoints, not internal server functions", () => {
    expect(portalFunctionAllowed("src/lib/portal.functions.ts", "getPortalHome")).toBe(true);
    expect(portalFunctionAllowed("src/lib/portal.functions.ts", "sendClientShare")).toBe(false);
    expect(portalFunctionAllowed("src/lib/prospects.functions.ts", "listProspects")).toBe(false);
  });
});