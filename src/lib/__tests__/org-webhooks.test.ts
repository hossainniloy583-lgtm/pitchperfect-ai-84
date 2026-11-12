import { describe, expect, it } from "vitest";
import { checkWebhookUrl, nextWebhookFailure, webhookPayload } from "../org-webhooks";
import { openWebhookSecret, postSignedWebhook, sealWebhookSecret, signWebhook, verifyWebhookSignature } from "../org-webhooks.server";

const event = { id: "00000000-0000-0000-0000-000000000001", event_type: "report.shared" as const, org_id: "org", space_id: "space", target_id: "report", counts: { reports: 1 }, created_at: new Date(0).toISOString() };
const publicDns = async () => ["93.184.216.34"];

describe("signed organization webhooks", () => {
  it("requires HTTPS and refuses private, credentialed or query-bearing URLs", () => {
    expect(checkWebhookUrl("http://example.com/hook")).toEqual({ ok: false, reason: "https_required" });
    expect(checkWebhookUrl("https://127.0.0.1/hook")).toEqual({ ok: false, reason: "private_address" });
    expect(checkWebhookUrl("https://user:pass@example.com/hook")).toEqual({ ok: false, reason: "credentials" });
    expect(checkWebhookUrl("https://example.com/hook?token=x")).toEqual({ ok: false, reason: "query_not_allowed" });
    expect(checkWebhookUrl("https://example.com/hook").ok).toBe(true);
  });
  it("encrypts the recoverable signing secret and verifies HMAC over timestamp and raw body", async () => {
    const encrypted = await sealWebhookSecret("shown-once", "server-key");
    expect(encrypted).not.toContain("shown-once");
    expect(await openWebhookSecret(encrypted, "server-key")).toBe("shown-once");
    await expect(openWebhookSecret(encrypted, "wrong-key")).rejects.toThrow();
    const signature = await signWebhook("secret", "123", "raw-body");
    expect(await verifyWebhookSignature("secret", "123", "raw-body", signature)).toBe(true);
    expect(await verifyWebhookSignature("secret", "123", "changed", signature)).toBe(false);
  });
  it("re-checks redirects and refuses a redirect to a private address", async () => {
    let calls = 0;
    const result = await postSignedWebhook("https://example.com/hook", "secret", event, "delivery", { resolve: publicDns, fetcher: async () => { calls++; return new Response(null, { status: 302, headers: { location: "https://127.0.0.1/hook" } }); } });
    expect(result).toEqual({ ok: false, errorCode: "private_address", statusCode: null });
    expect(calls).toBe(1);
  });
  it("signs a mocked HTTPS delivery without reading a response body", async () => {
    let headers: Headers | undefined;
    const result = await postSignedWebhook("https://example.com/hook", "secret", event, "delivery", { resolve: publicDns, fetcher: async (_input, init) => { headers = new Headers(init?.headers); return new Response(null, { status: 204 }); } });
    expect(result).toEqual({ ok: true, statusCode: 204 });
    expect(headers?.get("x-rover-signature")).toMatch(/^sha256=[a-f0-9]{64}$/);
    expect(headers?.get("x-rover-event")).toBe("report.shared");
  });
  it("keeps payloads to IDs, timestamps and numeric counts", () => {
    const payload = webhookPayload(event);
    expect(payload).toEqual({ id: event.id, type: "report.shared", org_id: "org", space_id: "space", target_id: "report", counts: { reports: 1 }, created_at: event.created_at });
    expect(JSON.stringify(payload)).not.toMatch(/body|email|contact|name|message/i);
    expect(() => webhookPayload({ ...event, counts: { reports: -1 } })).toThrow(/non-negative/);
  });
  it("backs off and disables after five consecutive failures", () => {
    expect(nextWebhookFailure(0, 0, new Date(0))).toMatchObject({ attempts: 1, failed: false, disabled: false, nextAttemptAt: new Date(60_000).toISOString() });
    expect(nextWebhookFailure(3, 4, new Date(0))).toMatchObject({ attempts: 4, failed: true, disabled: true });
  });
});
