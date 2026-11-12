import { hubspotObjectPath, hubspotRetryDelay, safeHubSpotError, type HubSpotEntity } from "./hubspot";

export type HubSpotConfig = { clientId?: string | undefined; clientSecret?: string | undefined; encryptionKey?: string | undefined; fetcher?: typeof fetch; sleep?: (ms: number) => Promise<void> };
export type TokenSet = { access_token: string; refresh_token: string; expires_in: number; hub_id?: number | string; hub_domain?: string };

const bytesToBase64 = (bytes: Uint8Array) => btoa(Array.from(bytes, b => String.fromCharCode(b)).join(""));
const base64ToBytes = (value: string) => Uint8Array.from(atob(value), c => c.charCodeAt(0));
async function encryptionKey(secret: string) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(secret));
  return crypto.subtle.importKey("raw", digest, "AES-GCM", false, ["encrypt", "decrypt"]);
}
export async function sealToken(value: string, secret?: string) {
  if (!secret) throw new Error("HubSpot: not configured (encryption key missing)");
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const encrypted = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, await encryptionKey(secret), new TextEncoder().encode(value));
  return `v1:${bytesToBase64(iv)}:${bytesToBase64(new Uint8Array(encrypted))}`;
}
export async function openToken(value: string, secret?: string) {
  if (!secret) throw new Error("HubSpot: not configured (encryption key missing)");
  if (!value.startsWith("v1:")) throw new Error("HubSpot tokens are not encrypted; reconnect HubSpot");
  const [, iv, payload] = value.split(":");
  if (!iv || !payload) throw new Error("Invalid encrypted HubSpot token");
  const decrypted = await crypto.subtle.decrypt({ name: "AES-GCM", iv: base64ToBytes(iv) }, await encryptionKey(secret), base64ToBytes(payload));
  return new TextDecoder().decode(decrypted);
}

async function formRequest(path: string, fields: Record<string, string>, config: HubSpotConfig) {
  const response = await (config.fetcher ?? fetch)(`https://api.hubapi.com${path}`, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams(fields) });
  if (!response.ok) { await response.body?.cancel().catch(() => undefined); throw new Error(safeHubSpotError(response.status)); }
  return response.json() as Promise<TokenSet>;
}
export async function exchangeHubSpotCode(code: string, redirectUri: string, config: HubSpotConfig) {
  if (!config.clientId || !config.clientSecret) throw new Error("HubSpot: not configured (app credentials missing)");
  return formRequest("/oauth/v1/token", { grant_type: "authorization_code", client_id: config.clientId, client_secret: config.clientSecret, redirect_uri: redirectUri, code }, config);
}
export async function refreshHubSpotToken(refreshToken: string, config: HubSpotConfig) {
  if (!config.clientId || !config.clientSecret) throw new Error("HubSpot: not configured (app credentials missing)");
  return formRequest("/oauth/v1/token", { grant_type: "refresh_token", client_id: config.clientId, client_secret: config.clientSecret, refresh_token: refreshToken }, config);
}
export async function revokeHubSpotToken(refreshToken: string, config: HubSpotConfig) {
  const response = await (config.fetcher ?? fetch)(`https://api.hubapi.com/oauth/v1/refresh-tokens/${encodeURIComponent(refreshToken)}`, { method: "DELETE" });
  if (!response.ok && response.status !== 404) { await response.body?.cancel().catch(() => undefined); throw new Error(safeHubSpotError(response.status)); }
}

export async function pushHubSpotEntity(entity: HubSpotEntity, properties: Record<string, string | number | undefined>, externalId: string | undefined, accessToken: string, config: HubSpotConfig = {}) {
  const fetcher = config.fetcher ?? fetch, sleep = config.sleep ?? (ms => new Promise<void>(resolve => setTimeout(resolve, ms)));
  for (let attempt = 0; attempt < 4; attempt++) {
    const response = await fetcher(`https://api.hubapi.com${hubspotObjectPath(entity, externalId)}`, {
      method: externalId ? "PATCH" : "POST",
      headers: { authorization: `Bearer ${accessToken}`, "content-type": "application/json" },
      body: JSON.stringify({ properties }),
    });
    if (response.ok) {
      const body = await response.json() as { id?: string };
      if (!body.id) throw new Error("HubSpot response had no record ID");
      return body.id;
    }
    await response.body?.cancel().catch(() => undefined);
    if ((response.status === 429 || response.status >= 500) && attempt < 3) {
      await sleep(hubspotRetryDelay(attempt, response.headers.get("retry-after")));
      continue;
    }
    throw new Error(safeHubSpotError(response.status));
  }
  throw new Error("HubSpot request failed");
}

export async function sha256(value: string) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, "0")).join("");
}
