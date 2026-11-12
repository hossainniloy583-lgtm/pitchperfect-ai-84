export type PortalDomain = { org_id: string; domain: string; verification_token: string; status: "pending" | "verified"; failure_reason: string | null; verified_at: string | null; last_checked_at: string | null; created_at: string; updated_at: string };

export function normalizePortalDomain(value: string) {
  const domain = value.trim().toLowerCase().replace(/\.$/, "");
  if (domain.length < 4 || domain.length > 253 || domain.includes(":") || domain.includes("/") || domain.includes("@")) throw new Error("Enter a domain such as portal.agency.com");
  const labels = domain.split(".");
  if (labels.length < 2 || labels.some(label => !/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label)) || !/^[a-z]{2,63}$/.test(labels.at(-1) ?? "")) throw new Error("Enter a domain such as portal.agency.com");
  return domain;
}
export function portalTxtName(domain: string) { return `_rover-portal.${normalizePortalDomain(domain)}`; }
export function portalTxtValue(token: string) { return `rover-portal-verification=${token}`; }
export function cleanTxtAnswer(data: string) {
  const quoted = [...data.matchAll(/"([^"]*)"/g)].map(match => match[1]).join("");
  return (quoted || data).trim();
}
