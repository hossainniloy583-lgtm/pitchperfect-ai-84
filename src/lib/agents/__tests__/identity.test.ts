import { describe, expect, it } from "vitest";
import { resolveAgent } from "../identity";

describe("agent identity precedence", () => {
  it("falls back to config defaults", () => {
    const a = resolveAgent("scout", {});
    expect(a.name).toBe("Contact Scout");
    expect(a.id).toBe("scout");
    expect(a.overridden).toBe(false);
  });
  it("applies saved override but keeps the stable id", () => {
    const a = resolveAgent("scout", { scout: { agent_id: "scout", display_name: "Maya", role_label: null, avatar_url: null, enabled: true } });
    expect(a.name).toBe("Maya");
    expect(a.defaultName).toBe("Contact Scout");
    expect(a.id).toBe("scout");
    expect(a.overridden).toBe(true);
    expect(a.initials).toBe("M");
  });
});
