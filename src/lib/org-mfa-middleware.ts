import { createMiddleware } from "@tanstack/react-start";
import { orgIdFromFunctionInput, mfaBlocked } from "./org-mfa";

/** Global endpoint guard: personal calls pass through; every requested org scope must satisfy its MFA policy. */
export const enforceOrgMfa = createMiddleware({ type: "function" }).server(async ({ next, data, serverFnMeta }) => {
  if (serverFnMeta.filename.endsWith("security.functions.ts")) return next(); // Enrollment/status remains reachable.
  const { getRequestHeader } = await import("@tanstack/react-start/server");
  const authorization = getRequestHeader("authorization");
  if (!authorization) return next();
  const { ACCOUNT_HEADER, decodeAccountHeader } = await import("./account-current");
  const orgId = decodeAccountHeader(getRequestHeader(ACCOUNT_HEADER))?.orgId ?? orgIdFromFunctionInput(data);
  if (!orgId) return next(); // Personal-only use is deliberately unaffected.

  const token = authorization.replace(/^Bearer /, "");
  const url = process.env["SUPABASE_URL"], key = process.env["SUPABASE_PUBLISHABLE_KEY"];
  if (!url || !key) throw new Error("Security check unavailable.");
  const { createClient } = await import("@supabase/supabase-js");
  const db = createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { headers: { Authorization: authorization } },
  });
  const [{ data: claims, error: claimsError }, { data: required, error: policyError }] = await Promise.all([
    db.auth.getClaims(token),
    db.rpc("org_mfa_required", { _org: orgId }),
  ]);
  if (claimsError || !claims?.claims || policyError) throw new Error("Security check unavailable.");
  if (mfaBlocked(required === true, claims.claims["aal"])) {
    throw new Error("Two-factor authentication required. Open Settings → Security to enroll or verify.");
  }
  return next();
});
