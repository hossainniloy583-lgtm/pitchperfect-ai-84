export const API_RESOURCES = ["clients", "prospects", "deals", "reports"] as const;
export type ApiResource = (typeof API_RESOURCES)[number];
export const API_RATE_LIMIT = 60;

export type ApiKeyGrant = {
  id: string;
  orgId: string;
  spaceId: string | null;
  scopes: string[];
  remaining: number;
};

function base64Url(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
}

export function randomSecret(bytes = 32): string {
  const value = new Uint8Array(bytes);
  crypto.getRandomValues(value);
  return base64Url(value);
}

export function newOrgApiKey(): string {
  return `rvr_org_${randomSecret(32)}`;
}

export async function hashOrgApiKey(key: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(key));
  return [...new Uint8Array(digest)].map(byte => byte.toString(16).padStart(2, "0")).join("");
}

export function apiKeyError(grant: ApiKeyGrant, resource: string, requestedSpaceId?: string): "not_found" | "forbidden" | null {
  if (!API_RESOURCES.includes(resource as ApiResource)) return "not_found";
  if (!grant.scopes.includes(resource)) return "forbidden";
  if (grant.spaceId && requestedSpaceId && grant.spaceId !== requestedSpaceId) return "forbidden";
  return null;
}

export function apiKeyExpiry(days?: number): string | null {
  if (days === undefined) return null;
  if (!Number.isInteger(days) || days < 1 || days > 365) throw new Error("Expiry must be between 1 and 365 days.");
  return new Date(Date.now() + days * 86_400_000).toISOString();
}
