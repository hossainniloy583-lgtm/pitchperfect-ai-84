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
/** Monthly outreach rewrites; Pro and Agency are unlimited. */
export const OUTREACH_LIMITS: Record<string, number> = { Free: 20, Starter: 150 };

export function normalizeTier(plan: string | null | undefined): Tier {
  return (TIERS as readonly string[]).includes(plan ?? "") ? (plan as Tier) : "Free";
}

export function hasFeature(plan: string | null | undefined, feature: Feature) {
  return TIERS.indexOf(normalizeTier(plan)) >= TIERS.indexOf(FEATURES[feature]);
}

export function channelAllowed(plan: string | null | undefined, channel: string) {
  return hasFeature(plan, "all_channels") || FREE_CHANNELS.includes(channel);
}
