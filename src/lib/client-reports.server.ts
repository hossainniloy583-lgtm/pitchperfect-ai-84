import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import { applyScope } from "./rover-scope";
import { resolveReportBranding } from "./agency-clients";
import { nextReportDue, reportPeriod } from "./client-reports";

export async function loadClientReports(db: SupabaseClient<Database>, userId: string, orgId: string, spaceId: string) {
  const scope = { kind: "client" as const, orgId, spaceId };
  const reports = await applyScope(db.from("client_reports").select("*"), scope, userId).order("created_at", { ascending: false }).limit(100);
  if (reports.error) throw new Error("Reports unavailable.");
  return reports.data ?? [];
}
export async function reportBranding(orgId: string, spaceId: string) {
  const { supabaseAdmin: admin } = await import("@/integrations/supabase/client.server");
  const [{ data: space }, { data: org }] = await Promise.all([admin.from("spaces").select("name,brand_color,brand_logo_path").eq("org_id", orgId).eq("id", spaceId).single(), admin.from("orgs").select("name,created_by,brand_color,brand_logo_path").eq("id", orgId).single()]);
  if (!space || !org) throw new Error("Report branding unavailable.");
  const { data: profile } = await admin.from("profiles").select("agency_name,brand_color,brand_logo_url").eq("id", org.created_by).maybeSingle();
  async function sign(path: string | null) {
    if (!path) return null; const { data } = await admin.storage.from("workspace-files").createSignedUrl(path, 600);
    if (!data) return null; const base = process.env["VITE_SUPABASE_URL"]; if (!base) return data.signedUrl;
    const url = new URL(data.signedUrl), browser = new URL(base); url.host = browser.host; url.protocol = browser.protocol; url.pathname = `${browser.pathname.replace(/\/$/, "")}${url.pathname}`; return url.toString();
  }
  const [clientLogo, agencyLogo] = await Promise.all([sign(space.brand_logo_path), sign(org.brand_logo_path)]);
  return resolveReportBranding({ name: space.name, color: space.brand_color, logoUrl: clientLogo }, { name: org.name, color: org.brand_color, logoUrl: agencyLogo }, { name: profile?.agency_name, color: profile?.brand_color, logoUrl: profile?.brand_logo_url });
}
/** A lease and a unique schedule key make retries safe. This path can only INSERT drafts, never share them. */
export async function runClientReportDrafts(now = new Date(), fixtureSpaceId?: string) {
  const { withLease } = await import("./routines.server");
  return withLease("client-report-drafts", async () => {
    const { supabaseAdmin: admin } = await import("@/integrations/supabase/client.server");
    let query = admin.from("client_report_schedules").select("*").neq("cadence", "off").lte("next_due_at", now.toISOString()).order("next_due_at").limit(10);
    if (fixtureSpaceId) query = query.eq("space_id", fixtureSpaceId);
    const { data, error } = await query;
    if (error) throw new Error("Report schedule unavailable."); let drafted = 0;
    for (const s of data ?? []) {
      const { localParts } = await import("./connect"); const date = localParts(now, s.timezone).date; const kind = s.cadence === "week" ? "week" : "month"; const period = reportPeriod(kind, date);
      const { data: id, error: buildError } = await admin.rpc("client_report_build", { _org: s.org_id, _space: s.space_id, _actor: s.created_by, _kind: kind, _start: period.start, _end: period.end, _highlights: "", _meetings: false, _key: `${s.id}:${period.start}` });
      if (buildError) continue;
      if (id) drafted++;
      await admin.from("client_report_schedules").update({ next_due_at: nextReportDue(kind, date, s.timezone) }).eq("id", s.id);
    }
    return { drafted };
  });
}