import { isBlockedAddress } from "./link-safety";
import { dohResolve, type Resolver } from "./link-preview.server";
import { checkWebhookUrl, nextWebhookFailure, webhookPayload, WEBHOOK_DISABLE_FAILURES, WEBHOOK_MAX_ATTEMPTS, type WebhookEventType } from "./org-webhooks";

type Admin = Awaited<typeof import("@/integrations/supabase/client.server")>["supabaseAdmin"];
type DeliveryDeps = { resolve?: Resolver; fetcher?: typeof fetch; now?: () => Date };

function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
}
function base64UrlBytes(value: string): Uint8Array<ArrayBuffer> {
  const binary = atob(value.replaceAll("-", "+").replaceAll("_", "/"));
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index++) bytes[index] = binary.charCodeAt(index);
  return bytes;
}
async function encryptionKey(secret: string): Promise<CryptoKey> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`rover-org-webhook-v1:${secret}`));
  return crypto.subtle.importKey("raw", digest, "AES-GCM", false, ["encrypt", "decrypt"]);
}
export async function sealWebhookSecret(secret: string, serverSecret: string): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const encrypted = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, await encryptionKey(serverSecret), new TextEncoder().encode(secret));
  return `v1.${bytesToBase64Url(iv)}.${bytesToBase64Url(new Uint8Array(encrypted))}`;
}
export async function openWebhookSecret(ciphertext: string, serverSecret: string): Promise<string> {
  const [version, iv, encrypted] = ciphertext.split(".");
  if (version !== "v1" || !iv || !encrypted) throw new Error("Invalid webhook secret");
  const decrypted = await crypto.subtle.decrypt({ name: "AES-GCM", iv: base64UrlBytes(iv) }, await encryptionKey(serverSecret), base64UrlBytes(encrypted));
  return new TextDecoder().decode(decrypted);
}

export async function signWebhook(secret: string, timestamp: string, body: string): Promise<string> {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const signature = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(`${timestamp}.${body}`));
  return `sha256=${[...new Uint8Array(signature)].map(byte => byte.toString(16).padStart(2, "0")).join("")}`;
}

export async function verifyWebhookSignature(secret: string, timestamp: string, body: string, actual: string): Promise<boolean> {
  const expected = await signWebhook(secret, timestamp, body);
  if (expected.length !== actual.length) return false;
  let difference = 0;
  for (let index = 0; index < expected.length; index++) difference |= expected.charCodeAt(index) ^ actual.charCodeAt(index);
  return difference === 0;
}

async function publicDestination(raw: string, resolve: Resolver, signal: AbortSignal) {
  const checked = checkWebhookUrl(raw);
  if (!checked.ok) return checked;
  const parsed = new URL(checked.url);
  const literal = /^(\d{1,3}\.){3}\d{1,3}$/.test(parsed.hostname) || parsed.hostname.includes(":");
  if (!literal) {
    const addresses = await resolve(parsed.hostname, signal);
    if (!addresses.length) return { ok: false as const, reason: "unresolved" };
    if (addresses.some(isBlockedAddress)) return { ok: false as const, reason: "private_address" };
  }
  return checked;
}

/** HTTPS POST with a fresh SSRF/DNS check on every hop; response bodies are never read or logged. */
export async function postSignedWebhook(url: string, secret: string, event: Parameters<typeof webhookPayload>[0], deliveryId: string, deps: DeliveryDeps = {}) {
  const resolve = deps.resolve ?? dohResolve, fetcher = deps.fetcher ?? fetch;
  const body = JSON.stringify(webhookPayload(event));
  const timestamp = String(Math.floor((deps.now?.() ?? new Date()).getTime() / 1000));
  const signature = await signWebhook(secret, timestamp, body);
  let current = url;
  for (let hop = 0; hop <= 3; hop++) {
    const checked = await publicDestination(current, resolve, AbortSignal.timeout(10_000));
    if (!checked.ok) return { ok: false as const, errorCode: checked.reason, statusCode: null };
    try {
      const response = await fetcher(checked.url, {
        method: "POST", redirect: "manual", signal: AbortSignal.timeout(10_000),
        headers: { "Content-Type": "application/json", "User-Agent": "Rover-Webhooks/1.0", "X-Rover-Delivery": deliveryId, "X-Rover-Event": event.event_type, "X-Rover-Timestamp": timestamp, "X-Rover-Signature": signature }, body,
      });
      await response.body?.cancel().catch(() => undefined);
      if (response.status >= 300 && response.status < 400) {
        const location = response.headers.get("location");
        if (!location || hop === 3) return { ok: false as const, errorCode: "bad_redirect", statusCode: response.status };
        current = new URL(location, checked.url).toString();
        continue;
      }
      if (!response.ok) return { ok: false as const, errorCode: "http_status", statusCode: response.status };
      return { ok: true as const, statusCode: response.status };
    } catch {
      return { ok: false as const, errorCode: "fetch_failed", statusCode: null };
    }
  }
  return { ok: false as const, errorCode: "too_many_redirects", statusCode: null };
}

export async function queueOrgWebhookEvent(admin: Admin, input: { orgId: string; spaceId?: string | null; targetId?: string | null; type: WebhookEventType; counts?: Record<string, number> }) {
  const { data: event, error } = await admin.from("org_webhook_events").insert({ org_id: input.orgId, space_id: input.spaceId ?? null, target_id: input.targetId ?? null, event_type: input.type, counts: input.counts ?? {} }).select("id").single();
  if (error || !event) throw new Error("Could not queue webhook event");
  const { data: endpoints, error: endpointError } = await admin.from("org_webhook_endpoints").select("id").eq("org_id", input.orgId).is("disabled_at", null).contains("events", [input.type]);
  if (endpointError) throw new Error("Could not queue webhook deliveries");
  if (endpoints?.length) {
    const { error: dispatchError } = await admin.from("org_webhook_dispatches").insert(endpoints.map(endpoint => ({ org_id: input.orgId, event_id: event.id, endpoint_id: endpoint.id })));
    if (dispatchError) throw new Error("Could not queue webhook deliveries");
  }
  return event.id as string;
}

export async function deliverOrgWebhooks(admin: Admin, serverSecret: string, deps: DeliveryDeps & { limit?: number; eventId?: string } = {}) {
  let query = admin.from("org_webhook_dispatches").select("*").is("delivered_at", null).is("failed_at", null).lte("next_attempt_at", (deps.now?.() ?? new Date()).toISOString()).order("next_attempt_at").limit(Math.min(20, deps.limit ?? 10));
  if (deps.eventId) query = query.eq("event_id", deps.eventId);
  const { data: pending, error } = await query;
  if (error) throw new Error("Webhook queue unavailable");
  let delivered = 0, failed = 0;
  for (const dispatch of pending ?? []) {
    if (dispatch.lease_expires_at && Date.parse(dispatch.lease_expires_at) > (deps.now?.() ?? new Date()).getTime()) continue;
    const now = deps.now?.() ?? new Date();
    const { data: claimed } = await admin.from("org_webhook_dispatches").update({ lease_expires_at: new Date(now.getTime() + 60_000).toISOString() }).eq("id", dispatch.id).is("delivered_at", null).is("failed_at", null).select("id");
    if (!claimed?.length) continue;
    const [{ data: endpoint }, { data: event }] = await Promise.all([
      admin.from("org_webhook_endpoints").select("*").eq("id", dispatch.endpoint_id).eq("org_id", dispatch.org_id).single(),
      admin.from("org_webhook_events").select("*").eq("id", dispatch.event_id).eq("org_id", dispatch.org_id).single(),
    ]);
    if (!endpoint || !event || endpoint.disabled_at) {
      await admin.from("org_webhook_dispatches").update({ failed_at: now.toISOString(), lease_expires_at: null }).eq("id", dispatch.id);
      continue;
    }
    const secret = await openWebhookSecret(endpoint.secret_ciphertext, serverSecret);
    const result = await postSignedWebhook(endpoint.url, secret, event as Parameters<typeof webhookPayload>[0], dispatch.id, deps);
    const attempt = dispatch.attempts + 1;
    await admin.from("org_webhook_delivery_logs").insert({ org_id: dispatch.org_id, dispatch_id: dispatch.id, endpoint_id: endpoint.id, event_id: event.id, attempt, status_code: result.statusCode, error_code: result.ok ? null : result.errorCode });
    if (result.ok) {
      await admin.from("org_webhook_dispatches").update({ attempts: attempt, delivered_at: now.toISOString(), lease_expires_at: null, last_status_code: result.statusCode }).eq("id", dispatch.id);
      await admin.from("org_webhook_endpoints").update({ consecutive_failures: 0, disabled_at: null, disabled_reason: null }).eq("id", endpoint.id);
      delivered++;
    } else {
      const failure = nextWebhookFailure(dispatch.attempts, endpoint.consecutive_failures, now);
      await admin.from("org_webhook_dispatches").update({ attempts: failure.attempts, failed_at: failure.failed ? now.toISOString() : null, next_attempt_at: failure.nextAttemptAt, lease_expires_at: null, last_status_code: result.statusCode }).eq("id", dispatch.id);
      await admin.from("org_webhook_endpoints").update({ consecutive_failures: failure.consecutiveFailures, disabled_at: failure.disabled ? now.toISOString() : null, disabled_reason: failure.disabled ? "repeated_delivery_failures" : null }).eq("id", endpoint.id);
      failed++;
    }
  }
  return { delivered, failed, inspected: pending?.length ?? 0 };
}

export const WEBHOOK_LIMITS = { attempts: WEBHOOK_MAX_ATTEMPTS, disableFailures: WEBHOOK_DISABLE_FAILURES };
