export const HUBSPOT_API_VERSION = "2026-09";
export const HUBSPOT_OUTCOMES = ["open", "won", "lost"] as const;
export type HubSpotEntity = "company" | "contact" | "deal";

export function hubspotObjectPath(entity: HubSpotEntity, externalId?: string) {
  const object = entity === "company" ? "companies" : entity === "contact" ? "contacts" : "deals";
  return `/crm/objects/${HUBSPOT_API_VERSION}/${object}${externalId ? `/${encodeURIComponent(externalId)}` : ""}`;
}

export function hubspotRetryDelay(attempt: number, retryAfter?: string | null) {
  const requested = retryAfter ? Number(retryAfter) : Number.NaN;
  if (Number.isFinite(requested) && requested >= 0) return Math.min(30_000, requested * 1000);
  return Math.min(8_000, 500 * 2 ** attempt);
}

export function safeHubSpotError(status: number) {
  return `HubSpot request failed (${status})`;
}

export function isMockHubSpotPortal(portalId: string | null | undefined) {
  return portalId?.startsWith("mock:") === true;
}

export function splitContactName(fullName: string) {
  const parts = fullName.trim().split(/\s+/).filter(Boolean);
  return { firstname: parts.shift() ?? fullName.trim(), lastname: parts.join(" ") || undefined };
}
