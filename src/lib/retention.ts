export const RETENTION_DEFAULTS = { auditDays: 365, syncLogDays: 90, notificationDays: 90, reportLinkDays: 30 } as const;
export type RetentionSettings = { auditDays: number; syncLogDays: number; notificationDays: number; reportLinkDays: number };

export function validateRetention(settings: RetentionSettings): RetentionSettings {
  const limits = { auditDays: [90, 3650], syncLogDays: [7, 3650], notificationDays: [7, 3650], reportLinkDays: [1, 365] } as const;
  for (const key of Object.keys(limits) as (keyof typeof limits)[]) {
    const value = settings[key]; const [min, max] = limits[key];
    if (!Number.isInteger(value) || value < min || value > max) throw new Error(`${key} must be ${min}–${max} days`);
  }
  return settings;
}

// A5a intentionally excludes prospects, deals, contacts, drafts, reports and every other core client record.
export const RETENTION_TABLES = ["org_audit_events", "hubspot_sync_logs", "notifications", "report_links"] as const;
