import { createMiddleware } from "@tanstack/react-start";
import { orgIdFromFunctionInput } from "./org-mfa";
import { ssoSessionAllowed } from "./org-sso";

/** Personal calls pass through; requested organization scopes require OAuth/SAML when SSO-only is enabled. */
export const enforceOrgSso = createMiddleware({ type: "function" }).server(async ({ next, data, serverFnMeta }) => {
  if (serverFnMeta.filename.endsWith("security.functions.ts")) return next();
  const { getRequestHeader } = await import("@tanstack/react-start/server");
  const authorization = getRequestHeader("authorization");
  if (!authorization) return next();
  const { ACCOUNT_HEADER, decodeAccountHeader } = await import("./account-current");
  const orgId = decodeAccountHeader(getRequestHeader(ACCOUNT_HEADER))?.orgId ?? orgIdFromFunctionInput(data);
  if (!orgId) return next();
  const token = authorization.replace(/^Bearer /, "");
  const url = process.env["SUPABASE_URL"], key = process.env["SUPABASE_PUBLISHABLE_KEY"];
  if (!url || !key) throw new Error("SSO policy check unavailable.");
  const { createClient } = await import("@supabase/supabase-js");
  const db = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false }, global: { headers: { Authorization: authorization } } });
  const [{ data: claims, error: claimsError }, { data: required, error: policyError }] = await Promise.all([
    db.auth.getClaims(token), db.rpc("org_sso_required", { _org: orgId }),
  ]);
  if (claimsError || !claims?.claims || policyError) throw new Error("SSO policy check unavailable.");
  if (!ssoSessionAllowed(required === true, claims.claims["amr"])) throw new Error("This organization requires Google, Microsoft or SAML sign-in.");
  return next();
});
