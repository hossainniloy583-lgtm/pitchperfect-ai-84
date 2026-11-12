export function normalizeAllowedDomains(input: string[]): string[] {
  const domains = [...new Set(input.map(value => value.trim().toLowerCase()).filter(Boolean))];
  if (domains.length > 20) throw new Error("At most 20 email domains are allowed.");
  for (const domain of domains) {
    if (!/^([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(domain)) throw new Error(`Invalid email domain: ${domain}`);
  }
  return domains;
}

export function ssoSessionAllowed(required: boolean, amr: unknown): boolean {
  if (!required) return true;
  if (!Array.isArray(amr)) return false;
  return amr.some(entry => entry && typeof entry === "object" && ["oauth", "sso", "saml"].includes(String((entry as { method?: unknown }).method ?? "")));
}

export function canAutoJoinDomain(enabled: boolean, allowedDomains: string[], email: string): boolean {
  const domain = email.trim().toLowerCase().split("@")[1] ?? "";
  return enabled && normalizeAllowedDomains(allowedDomains).includes(domain);
}
