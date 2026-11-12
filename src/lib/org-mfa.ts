// Client-safe MFA gate rules. The server middleware owns enforcement; this module only extracts a requested scope.
export function orgIdFromFunctionInput(value: unknown): string | null {
  if (!value || typeof value !== "object") return null;
  const row = value as Record<string, unknown>;
  for (const key of ["orgId", "org_id", "org"]) {
    if (typeof row[key] === "string") return row[key];
  }
  for (const key of ["scope", "account"]) {
    const nested = row[key];
    if (nested && typeof nested === "object") {
      const org = (nested as Record<string, unknown>)["orgId"];
      if (typeof org === "string") return org;
    }
  }
  return null;
}

export function mfaBlocked(required: boolean, aal: unknown): boolean {
  return required && aal !== "aal2";
}
