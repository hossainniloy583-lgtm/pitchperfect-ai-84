// Client-safe plan & feature rules. Server enforces the same rules via entitlements.server.ts.
export const TIERS = ["Free", "Starter", "Pro", "Agency"] as const;
export type Tier = (typeof TIERS)[number];

export const FEATURES = {
  full_report: "Starter",
  all_channels: "Starter",
  star_prospects: "Starter",
  pdf_export: "Starter",
  advanced_report: "Pro",
  unlimited_outreach: "Pro",
  pipeline: "Pro",
  sheet_export: "Pro",
  agency_workflow: "Agency",
} as const satisfies Record<string, Tier>;
export type Feature = keyof typeof FEATURES;

export const FEATURE_LABELS: Record<Feature, string> = {
  full_report: "Full opportunity reports",
  all_channels: "All outreach channels",
  star_prospects: "Starred prospects",
  pdf_export: "PDF report export",
  advanced_report: "Advanced prospect analysis",
  unlimited_outreach: "Unlimited outreach generation",
  pipeline: "Lead pipeline",
  sheet_export: "Excel & Google Sheets export",
  agency_workflow: "Agency workflow",
};

export const FREE_CHANNELS = ["email", "linkedin"];

/** Single source of truth for monthly quotas. `null` = unlimited. Server enforcement and every UI read this. */
export type UsageKind = "analysis" | "lead_reveal" | "outreach";
export const PLAN_QUOTAS: Record<Tier, Record<UsageKind, number | null>> = {
  Free: { analysis: 10, lead_reveal: 50, outreach: 20 },
  Starter: { analysis: 100, lead_reveal: 200, outreach: 150 },
  Pro: { analysis: 250, lead_reveal: 400, outreach: null },
  Agency: { analysis: 2000, lead_reveal: 5000, outreach: null },
};
/** Monthly outreach rewrites; Pro and Agency are unlimited. Derived from PLAN_QUOTAS. */
export const OUTREACH_LIMITS: Record<string, number> = { Free: 20, Starter: 150 };

export type TierSource = "subscription" | "override" | "admin";
export type ActiveOverride = { tier: string; reason: string; expires_at: string } | null;

/**
 * Effective tier = highest of: paid subscription, an unexpired explicit override, admin test access.
 * Every grant above the subscription is reported with its source so the UI can disclose it.
 */
export function resolveTier(input: { billed: string | null | undefined; isAdmin: boolean; override: ActiveOverride; nowIso: string }) {
  const billed = normalizeTier(input.billed);
  let tier: Tier = billed;
  let source: TierSource = "subscription";
  let reason: string | null = null;
  let expiresAt: string | null = null;
  const rank = (t: Tier) => TIERS.indexOf(t);
  const o = input.override && input.override.expires_at > input.nowIso ? input.override : null;
  if (o && rank(normalizeTier(o.tier)) > rank(tier)) {
    tier = normalizeTier(o.tier);
    source = "override";
    reason = o.reason;
    expiresAt = o.expires_at;
  }
  if (input.isAdmin && rank("Agency") > rank(tier)) {
    tier = "Agency";
    source = "admin";
    reason = "Admin test access";
    expiresAt = null;
  }
  return { tier, billed, source, reason, expiresAt };
}

export function quotaFor(tier: string | null | undefined, kind: UsageKind) {
  return PLAN_QUOTAS[normalizeTier(tier)][kind];
}

export function normalizeTier(plan: string | null | undefined): Tier {
  return (TIERS as readonly string[]).includes(plan ?? "") ? (plan as Tier) : "Free";
}

export function hasFeature(plan: string | null | undefined, feature: Feature) {
  return TIERS.indexOf(normalizeTier(plan)) >= TIERS.indexOf(FEATURES[feature]);
}

export function channelAllowed(plan: string | null | undefined, channel: string) {
  return hasFeature(plan, "all_channels") || FREE_CHANNELS.includes(channel);
}
