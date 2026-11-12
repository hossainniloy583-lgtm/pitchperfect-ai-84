import { apiKeyError, hashOrgApiKey, type ApiResource } from "./org-api";

type Admin = Awaited<typeof import("@/integrations/supabase/client.server")>["supabaseAdmin"];

function boundedLimit(request: Request): number {
  const value = Number(new URL(request.url).searchParams.get("limit") ?? 50);
  return Number.isInteger(value) ? Math.max(1, Math.min(100, value)) : 50;
}

async function rows(admin: Admin, resource: ApiResource, grant: { orgId: string; spaceId: string | null }, limit: number) {
  if (resource === "clients") {
    let query = admin.from("spaces").select("id,name,kind,archived_at,target_meetings_per_month,created_at").eq("org_id", grant.orgId).eq("kind", "client").order("created_at", { ascending: false }).limit(limit);
    if (grant.spaceId) query = query.eq("id", grant.spaceId);
    return query;
  }
  if (resource === "prospects") {
    let query = admin.from("prospects").select("id,space_id,business_name,website,status,created_at").eq("org_id", grant.orgId).order("created_at", { ascending: false }).limit(limit);
    if (grant.spaceId) query = query.eq("space_id", grant.spaceId);
    return query;
  }
  if (resource === "deals") {
    let query = admin.from("deals").select("id,space_id,prospect_id,title,value,outcome,created_at").eq("org_id", grant.orgId).order("created_at", { ascending: false }).limit(limit);
    if (grant.spaceId) query = query.eq("space_id", grant.spaceId);
    return query;
  }
  let query = admin.from("client_reports").select("id,space_id,period_kind,period_start,period_end,shared_at,created_at").eq("org_id", grant.orgId).order("created_at", { ascending: false }).limit(limit);
  if (grant.spaceId) query = query.eq("space_id", grant.spaceId);
  return query;
}

/** Raw, versioned REST boundary. The key is exchanged for a service-only, rate-limited grant on every request. */
export async function handleOrgApiRequest(request: Request, resource: string): Promise<Response> {
  const authorization = request.headers.get("authorization") ?? "";
  const match = /^Bearer (rvr_org_[A-Za-z0-9_-]{43})$/.exec(authorization);
  if (!match) return Response.json({ error: "invalid_api_key" }, { status: 401, headers: { "Cache-Control": "no-store" } });
  const { supabaseAdmin: admin } = await import("@/integrations/supabase/client.server");
  const { data: rawGrant, error } = await admin.rpc("org_api_key_authenticate", { _hash: await hashOrgApiKey(match[1]!) });
  const grant = rawGrant as (import("./org-api").ApiKeyGrant & { error?: string }) | null;
  if (error) return Response.json({ error: "api_unavailable" }, { status: 503 });
  if (grant?.error === "rate_limited") return Response.json({ error: "rate_limited" }, { status: 429, headers: { "Retry-After": "60" } });
  if (grant?.error || !grant) return Response.json({ error: "invalid_api_key" }, { status: 401 });
  const requestedSpace = new URL(request.url).searchParams.get("space_id") ?? undefined;
  if (requestedSpace && !/^[0-9a-f-]{36}$/i.test(requestedSpace)) return Response.json({ error: "invalid_space" }, { status: 400 });
  const denied = apiKeyError(grant, resource, requestedSpace);
  if (denied === "not_found") return Response.json({ error: "not_found" }, { status: 404 });
  if (denied) return Response.json({ error: "scope_forbidden" }, { status: 403 });
  const scope = requestedSpace ?? grant.spaceId;
  const result = await rows(admin, resource as ApiResource, { orgId: grant.orgId, spaceId: scope ?? null }, boundedLimit(request));
  if (result.error) return Response.json({ error: "read_failed" }, { status: 503 });
  return Response.json({ data: result.data ?? [], meta: { count: result.data?.length ?? 0, remaining: grant.remaining } }, { headers: { "Cache-Control": "no-store", "X-RateLimit-Limit": "60", "X-RateLimit-Remaining": String(grant.remaining) } });
}
