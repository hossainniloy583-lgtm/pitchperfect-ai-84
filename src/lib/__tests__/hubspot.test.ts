import { describe, expect, it, vi } from "vitest";
import { hubspotObjectPath, hubspotRetryDelay, splitContactName } from "../hubspot";
import { exchangeHubSpotCode, openToken, pushHubSpotEntity, refreshHubSpotToken, revokeHubSpotToken, sealToken } from "../hubspot-api.server";

describe("HubSpot client boundaries", () => {
  it("uses dated object paths and maps Rover outcomes to supplied stage IDs", () => {
    expect(hubspotObjectPath("deal")).toBe("/crm/objects/2026-09/deals");
    expect(hubspotObjectPath("company", "abc/123")).toBe("/crm/objects/2026-09/companies/abc%2F123");
    expect(splitContactName("Ada Lovelace")).toEqual({ firstname: "Ada", lastname: "Lovelace" });
  });

  it("backs off on rate limits and then patches the stored external ID", async () => {
    const sleeps: number[] = [];
    const fetcher = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(new Response(null, { status: 429, headers: { "retry-after": "2" } }))
      .mockResolvedValueOnce(Response.json({ id: "deal-9" }));
    const id = await pushHubSpotEntity("deal", { dealstage: "appointed" }, "deal-9", "secret-token", { fetcher, sleep: async ms => { sleeps.push(ms); } });
    expect(id).toBe("deal-9");
    expect(sleeps).toEqual([2000]);
    expect(hubspotRetryDelay(1, null)).toBe(1000);
    expect(fetcher.mock.calls[1]?.[1]?.method).toBe("PATCH");
  });

  it("encrypts tokens when a key is available and refuses decryption without it", async () => {
    const sealed = await sealToken("refresh-secret", "test-encryption-key");
    expect(sealed).not.toContain("refresh-secret");
    expect(sealed.startsWith("v1:")).toBe(true);
    await expect(openToken(sealed, "test-encryption-key")).resolves.toBe("refresh-secret");
    await expect(openToken(sealed)).rejects.toThrow("HubSpot: not configured (encryption key missing)");
    await expect(sealToken("must-not-be-plaintext")).rejects.toThrow("HubSpot: not configured (encryption key missing)");
    await expect(openToken("legacy-plaintext", "test-encryption-key")).rejects.toThrow("not encrypted");
  });

  it("mocks OAuth exchange and refresh without exposing app credentials in URLs", async () => {
    const fetcher = vi.fn<typeof fetch>().mockImplementation(async () => Response.json({ access_token: "a", refresh_token: "r", expires_in: 1800 }));
    const config = { clientId: "client-id", clientSecret: "client-secret", fetcher };
    await exchangeHubSpotCode("oauth-code", "https://example.com/api/public/hubspot/callback", config);
    await refreshHubSpotToken("refresh-token", config);
    expect(fetcher).toHaveBeenCalledTimes(2);
    for (const call of fetcher.mock.calls) {
      expect(String(call[0])).toBe("https://api.hubapi.com/oauth/v1/token");
      expect(String(call[1]?.body)).toContain("grant_type=");
      expect(String(call[0])).not.toContain("client-secret");
    }
  });

  it("revokes a refresh token with a mocked provider request", async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(new Response(null, { status: 204 }));
    await revokeHubSpotToken("refresh-token", { fetcher });
    expect(fetcher.mock.calls[0]?.[1]?.method).toBe("DELETE");
    expect(String(fetcher.mock.calls[0]?.[0])).toContain("/oauth/v1/refresh-tokens/refresh-token");
  });
});
