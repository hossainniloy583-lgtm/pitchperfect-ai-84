import { describe, expect, it } from "vitest";
import {
  PLAYBOOK_LIMITS, MAX_STEPS, canActivatePlaybook, impliedKinds, playbookLimit,
  stepAgents, stepsFromPlan, validatePlaybook, PLAYBOOK_TEMPLATES,
} from "../playbooks";
import { effectiveLevel } from "../guardrails";

const agents = stepAgents([]);

describe("playbook limits", () => {
  it("enforces plan caps", () => {
    expect(PLAYBOOK_LIMITS).toEqual({ Free: 0, Starter: 3, Pro: 20, Agency: 60 });
    expect(playbookLimit("free")).toBe(0);
    expect(canActivatePlaybook("Starter", 2)).toBe(true);
    expect(canActivatePlaybook("Starter", 3)).toBe(false);
  });
});

describe("validatePlaybook", () => {
  it("accepts a valid playbook", () => {
    expect(validatePlaybook({ name: "Pitch", steps: [{ agent_id: "writer", instruction: "Draft outreach email." }] }, agents)).toEqual([]);
  });
  it("rejects more than 8 steps", () => {
    const steps = Array.from({ length: MAX_STEPS + 1 }, () => ({ agent_id: "researcher", instruction: "Research the company." }));
    expect(validatePlaybook({ name: "Too long", steps }, agents).join(" ")).toMatch(/at most 8/);
  });
  it("rejects an agent that cannot produce the implied output", () => {
    // Writer cannot produce contact research; Scout cannot write outreach.
    expect(validatePlaybook({ name: "Bad", steps: [{ agent_id: "writer", instruction: "Find the decision-maker contact." }] }, agents).join(" ")).toMatch(/cannot produce contact/);
    expect(validatePlaybook({ name: "Bad", steps: [{ agent_id: "scout", instruction: "Draft the outreach email." }] }, agents).join(" ")).toMatch(/cannot produce outreach/);
  });
  it("rejects unknown, lead and verifier steps", () => {
    expect(validatePlaybook({ name: "Bad", steps: [{ agent_id: "lead", instruction: "Coordinate." }] }, agents).join(" ")).toMatch(/unknown agent/);
    expect(validatePlaybook({ name: "Bad", steps: [{ agent_id: "verifier", instruction: "Audit." }] }, agents).join(" ")).toMatch(/unknown agent/);
  });
  it("rejects disabled custom agents and over-long fields", () => {
    const withCustom = stepAgents([{ slug: "nurture-pro", base_agent: "writer", name: "Nurture Pro", role: "Nurture", tools: ["ai"], enabled: false }]);
    const errors = validatePlaybook({ name: "x".repeat(61), description: "y".repeat(301), steps: [{ agent_id: "custom:nurture-pro", instruction: "Draft outreach." }] }, withCustom);
    expect(errors.join(" ")).toMatch(/60 characters/);
    expect(errors.join(" ")).toMatch(/300 characters/);
    expect(errors.join(" ")).toMatch(/disabled/);
  });
  it("accepts enabled custom agents within their base artifacts", () => {
    const withCustom = stepAgents([{ slug: "nurture-pro", base_agent: "writer", name: "Nurture Pro", role: "Nurture", tools: ["ai"], enabled: true }]);
    expect(validatePlaybook({ name: "OK", steps: [{ agent_id: "custom:nurture-pro", instruction: "Draft the follow-up." }] }, withCustom)).toEqual([]);
    expect(validatePlaybook({ name: "Bad", steps: [{ agent_id: "custom:nurture-pro", instruction: "Research the company website." }] }, withCustom).join(" ")).toMatch(/cannot produce research/);
  });
});

describe("impliedKinds", () => {
  it("maps instruction text to artifact kinds", () => {
    expect(impliedKinds("Draft a follow-up email")).toContain("follow_up");
    expect(impliedKinds("Prepare a proposal")).toContain("proposal");
    expect(impliedKinds("Research signals")).toContain("research");
  });
});

describe("stepsFromPlan", () => {
  it("drops lead/verifier steps and caps at 8", () => {
    const plan = { steps: [{ agent: "lead", instruction: "x" }, { agent: "scout", instruction: "Find contact" }, { agent: "verifier", instruction: "Audit" }] };
    expect(stepsFromPlan(plan)).toEqual([{ agent_id: "scout", instruction: "Find contact" }]);
  });
});

describe("templates", () => {
  it("all five templates validate against built-in agents", () => {
    expect(PLAYBOOK_TEMPLATES).toHaveLength(5);
    for (const t of PLAYBOOK_TEMPLATES) expect(validatePlaybook(t, agents)).toEqual([]);
  });
});

describe("playbook injection cannot raise autonomy", () => {
  it("an instruction demanding send_message auto changes nothing", () => {
    const level = effectiveLevel("send_message", { send_message: "auto" });
    expect(level).toBe("ask");
    expect(effectiveLevel("delete_data", { delete_data: "auto" })).toBe("never");
  });
});
