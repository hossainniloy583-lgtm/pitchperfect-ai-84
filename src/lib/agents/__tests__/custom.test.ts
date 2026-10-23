import { describe, expect, it } from "vitest";
import {
  CUSTOM_AGENT_LIMITS, CLONABLE_BASES, customAgentId, customAgentLimit, customByMention,
  customPolicy, isCustomAgentId, slugify, validateCustomAgent,
} from "../custom";
import { AGENT_POLICY } from "../policy";

describe("custom agent limits", () => {
  it("enforces plan caps", () => {
    expect(CUSTOM_AGENT_LIMITS).toEqual({ Free: 0, Starter: 1, Pro: 5, Agency: 15 });
    expect(customAgentLimit("Pro")).toBe(5);
  });
});

describe("base types", () => {
  it("never clones Lead or Verifier", () => {
    expect(CLONABLE_BASES).not.toContain("lead");
    expect(CLONABLE_BASES).not.toContain("verifier");
    expect(validateCustomAgent({ name: "Boss", role: "Leads", base_agent: "lead", tools: ["ai"] }).join(" ")).toMatch(/cannot be cloned/);
    expect(validateCustomAgent({ name: "Check", role: "Audits", base_agent: "verifier", tools: ["ai"] }).join(" ")).toMatch(/cannot be cloned/);
  });
});

describe("policy intersection", () => {
  it("a Writer-based custom agent cannot web search or create contacts", () => {
    const pol = customPolicy({ base_agent: "writer", tools: ["ai", "web_search", "business_db"] });
    expect(pol.tools).toEqual(["ai"]);
    expect(pol.artifacts).toEqual(AGENT_POLICY.writer.artifacts);
    expect(pol.artifacts).not.toContain("contact");
  });
  it("a Scout-based custom agent cannot write outreach", () => {
    const pol = customPolicy({ base_agent: "scout", tools: ["ai", "web_search"] });
    expect(pol.artifacts).toEqual(AGENT_POLICY.scout.artifacts);
    expect(pol.artifacts).not.toContain("outreach");
  });
  it("tools can only be narrowed, never widened", () => {
    expect(validateCustomAgent({ name: "W", role: "Writes", base_agent: "writer", tools: ["ai", "web_search"] }).join(" ")).toMatch(/only narrow/);
    expect(validateCustomAgent({ name: "W", role: "Writes", base_agent: "researcher", tools: ["ai"] })).toEqual([]);
  });
  it("inherits attempts, timeout and budget from the base exactly", () => {
    const pol = customPolicy({ base_agent: "manager", tools: ["ai"] });
    expect(pol.maxAttempts).toBe(AGENT_POLICY.manager.maxAttempts);
    expect(pol.timeoutMs).toBe(AGENT_POLICY.manager.timeoutMs);
    expect(pol.aiBudget).toBe(AGENT_POLICY.manager.aiBudget);
    expect(pol.canApprove).toBe(false);
  });
});

describe("validation", () => {
  it("enforces field limits and palette colors", () => {
    expect(validateCustomAgent({ name: "x".repeat(41), role: "r", base_agent: "writer", tools: ["ai"] }).join(" ")).toMatch(/40 characters/);
    expect(validateCustomAgent({ name: "N", role: "r".repeat(81), base_agent: "writer", tools: ["ai"] }).join(" ")).toMatch(/80 characters/);
    expect(validateCustomAgent({ name: "N", role: "r", job: "j".repeat(601), base_agent: "writer", tools: ["ai"] }).join(" ")).toMatch(/600 characters/);
    expect(validateCustomAgent({ name: "N", role: "r", base_agent: "writer", tools: ["ai"], color: "#ff00ff" }).join(" ")).toMatch(/palette/);
    expect(validateCustomAgent({ name: "N", role: "r", base_agent: "writer", tools: ["ai"], color: "var(--agent-writer)" })).toEqual([]);
  });
});

describe("identity helpers", () => {
  it("slugs and ids round-trip", () => {
    expect(slugify("Nurture Pro!")).toBe("nurture-pro");
    expect(customAgentId("nurture-pro")).toBe("custom:nurture-pro");
    expect(isCustomAgentId("custom:nurture-pro")).toBe(true);
    expect(isCustomAgentId("writer")).toBe(false);
  });
  it("mentions resolve to custom agents", () => {
    const customs = [{ slug: "nurture-pro", base_agent: "writer" as const, name: "Nurture Pro", role: "Nurture", tools: ["ai" as const], enabled: true }];
    expect(customByMention("nurturepro", customs)?.slug).toBe("nurture-pro");
    expect(customByMention("nurture-pro", customs)?.slug).toBe("nurture-pro");
    expect(customByMention("nobody", customs)).toBeNull();
  });
});
