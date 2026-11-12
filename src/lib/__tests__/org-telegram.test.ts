import { describe, expect, it } from "vitest";
import { ORG_TELEGRAM_KINDS, orgTelegramAlertText, orgTelegramCode, orgTelegramPreferences } from "../org-telegram";
import { deliverOrgTelegramAlerts } from "../org-telegram.server";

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

  it("delivers only static alert text through a mocked Telegram sender", async () => {
    const sent: { chat: string; text: string }[] = [];
    const updates: Record<string, unknown>[] = [];
    const admin = { from: (table: string) => {
      let operation = "select", patch: Record<string, unknown> = {};
      const filters: ((row: any) => boolean)[] = []; // eslint-disable-line @typescript-eslint/no-explicit-any
      const builder: any = { // eslint-disable-line @typescript-eslint/no-explicit-any
        select: () => builder,
        eq: (key: string, value: unknown) => { filters.push(row => row[key] === value); return builder; },
        is: (key: string, value: unknown) => { filters.push(row => (row[key] ?? null) === value); return builder; },
        order: () => builder,
        update: (value: Record<string, unknown>) => { operation = "update"; patch = value; return builder; },
        limit: async () => table === "org_telegram_notifications" ? { data: [{ id: "notice", org_id: "org", link_id: "link", kind: "sync_failed", target_id: "private-target-id", attempts: 0 }], error: null } : { data: [], error: null },
        maybeSingle: async () => ({ data: table === "org_telegram_links" ? { id: "link", external_chat_id: "fixture-chat", notifications: { sync_failed: true } } : null, error: null }),
        then: (resolve: (value: unknown) => unknown) => {
          if (operation === "update") updates.push(patch);
          return Promise.resolve({ data: operation === "update" && Object.keys(patch).includes("claim_until") && !Object.keys(patch).includes("delivered_at") ? [{ id: "notice" }] : [], error: null }).then(resolve);
        },
      };
      return builder;
    } };
    const result = await deliverOrgTelegramAlerts(admin as never, { send: async (chat, text) => { sent.push({ chat, text }); } });
    expect(result.delivered).toBe(1);
    expect(sent).toEqual([{ chat: "fixture-chat", text: "HubSpot sync needs attention. Open Rover to review." }]);
    expect(sent[0]?.text).not.toContain("private-target-id");
    expect(updates.some(update => update["delivered_at"])).toBe(true);
  });
});
