import { describe, expect, it } from "vitest";
import { ORG_TELEGRAM_KINDS, orgTelegramAlertText, orgTelegramCode, orgTelegramPreferences } from "../org-telegram";

describe("organization Telegram safeguards", () => {
  it("uses static body-free alert copy for every agency event", () => {
    for (const kind of ORG_TELEGRAM_KINDS) {
      const text = orgTelegramAlertText(kind);
      expect(text).toContain("Open Rover to review");
      expect(text).not.toMatch(/@|\b\d{3}[- ]\d{3}\b|message|draft body/i);
    }
  });

  it("accepts only the opaque one-time organization code shape", () => {
    expect(orgTelegramCode(`org_${"a".repeat(32)}`)).toBe(true);
    expect(orgTelegramCode("a".repeat(32))).toBe(false);
    expect(orgTelegramCode("org_short")).toBe(false);
  });

  it("drops unknown notification preferences", () => {
    expect(orgTelegramPreferences({ approval_waiting: false, sync_failed: true, unexpected: true })).toEqual({ approval_waiting: false, sync_failed: true });
  });
});
