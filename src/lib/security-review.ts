export type SecurityReview = {
  orgId: string;
  orgName: string;
  generatedAt: string;
  staff2fa: boolean;
  guest2fa: boolean;
  ssoOnlyStaff: boolean;
  ssoAutoJoin: boolean;
  allowedDomainCount: number;
  retention: { auditDays: number; syncLogDays: number; notificationDays: number; reportLinkDays: number };
  suppressionCount: number;
  apiKeyCount: number;
  webhookCount: number;
  hubspotTokenEncryption: boolean;
  telegramConfigured: boolean;
};

export type SecurityControl = { name: string; status: string; detail: string };

/** Display only controls implemented in Rover. Values come from the authorized organization snapshot. */
export function securityControls(review: SecurityReview): SecurityControl[] {
  return [
    { name: "Client data isolation", status: "Enforced", detail: "Organization and client-space boundaries use row-level security and scoped server checks." },
    { name: "Two-factor authentication", status: review.staff2fa ? "Required for staff" : "Available", detail: `Built-in TOTP/AAL2 enforcement. Guest requirement: ${review.guest2fa ? "on" : "off"}.` },
    { name: "Single sign-on", status: review.ssoOnlyStaff ? "SSO only for staff" : "Optional", detail: `Google and Microsoft sign-in; SAML SSO available on request. ${review.allowedDomainCount} allowed email domain(s); automatic member join ${review.ssoAutoJoin ? "on" : "off"} with no automatic client access.` },
    { name: "Audit log", status: "Append-only", detail: `Owner/admin access and audited exports. Retention: ${review.retention.auditDays} days.` },
    { name: "Data retention", status: "Scheduled", detail: `Sync logs ${review.retention.syncLogDays} days; notifications ${review.retention.notificationDays} days; expired report links ${review.retention.reportLinkDays} days. Core client records are excluded.` },
    { name: "Do-not-contact suppression", status: "Enforced", detail: `${review.suppressionCount} personal, organization or client entries in scope. Sending, approval, lead results, HubSpot push and agent sends are checked.` },
    { name: "API keys", status: "Available", detail: `${review.apiKeyCount} active key(s). Random keys are shown once, stored only as SHA-256 hashes, scoped, expirable and revocable.` },
    { name: "Signed webhooks", status: "Available", detail: `${review.webhookCount} enabled endpoint(s). Secrets are AES-GCM encrypted; HTTPS and SSRF checks apply to delivery and redirects. Payloads contain IDs and counts only.` },
    { name: "HubSpot tokens", status: review.hubspotTokenEncryption ? "Encryption configured" : "Not configured", detail: review.hubspotTokenEncryption ? "Server-side OAuth tokens are sealed with AES-GCM before storage." : "Token storage is refused until the encryption key is configured." },
    { name: "Share links", status: "Protected", detail: "Report and approval links use hashed, revocable tokens and expose snapshots rather than underlying private records." },
    { name: "Storage", status: "Private", detail: "Application storage buckets are private; files require authorized access." },
    { name: "Telegram alerts", status: review.telegramConfigured ? "Configured" : "Not configured", detail: "Optional private-chat linking uses one-time codes. Agency alerts contain no message bodies or contact details." },
  ];
}

export const SECURITY_SUBPROCESSORS = [
  { name: "Lovable Cloud", purpose: "Application hosting, database, authentication and private file storage" },
  { name: "Lovable AI Gateway", purpose: "AI-assisted research and drafting when used" },
  { name: "Apollo", purpose: "Lead discovery when the workspace has connected and enabled it" },
  { name: "HubSpot", purpose: "Optional, client-scoped one-way CRM synchronization" },
  { name: "Telegram", purpose: "Optional body-free notifications to a linked private chat" },
];
