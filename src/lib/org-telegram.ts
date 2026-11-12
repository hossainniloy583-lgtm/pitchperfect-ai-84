export const ORG_TELEGRAM_KINDS = ["approval_waiting", "client_decision", "sla_at_risk", "sync_failed"] as const;
export type OrgTelegramKind = typeof ORG_TELEGRAM_KINDS[number];

export const ORG_TELEGRAM_LABELS: Record<OrgTelegramKind, string> = {
  approval_waiting: "Approval waiting",
  client_decision: "Client decision",
  sla_at_risk: "Client service target at risk",
  sync_failed: "HubSpot sync needs attention",
};

/** Static, body-free copy: never interpolate client names, prospect details, message bodies or contacts. */
export function orgTelegramAlertText(kind: OrgTelegramKind) {
  return `${ORG_TELEGRAM_LABELS[kind]}. Open Rover to review.`;
}

export function orgTelegramCode(raw: string) {
  return raw.startsWith("org_") && raw.length === 36;
}

export function orgTelegramPreferences(input: Record<string, boolean>) {
  return Object.fromEntries(Object.entries(input).filter(([kind, value]) => ORG_TELEGRAM_KINDS.includes(kind as OrgTelegramKind) && typeof value === "boolean"));
}
