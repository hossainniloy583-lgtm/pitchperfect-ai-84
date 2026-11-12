import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import { resolveReportBranding } from "./agency-clients";
import { applyScope } from "./rover-scope";
import { brandingForHost } from "./agency-domains.server";

export async function loadPortalHome(db: SupabaseClient<Database>, userId: string, host?: string) {
  const { data: memberships, error } = await db.from("members").select("org_id,role").eq("user_id", userId).eq("role", "guest");
  if (error) throw new Error("Portal access unavailable.");
  const orgIds = (memberships ?? []).map(m => m.org_id);
  if (!orgIds.length) return null;
  const { data: spaces } = await db.from("spaces").select("id,org_id,name,brand_color,brand_logo_path,archived_at").in("org_id", orgIds).eq("kind", "client").order("created_at");
  const space = spaces?.[0];
  if (!space) return null;
  const { data: accessible } = await db.rpc("portal_space_readable", { _org: space.org_id, _space: space.id });
  if (!accessible) throw new Error("No access to this portal.");
  const [{ data: agency }, requests, items, tasks, docs, channels] = await Promise.all([
    db.from("orgs").select("name,created_by,brand_color,brand_logo_path").eq("id", space.org_id).single(),
    applyScope(db.from("client_share_requests").select("id,title,kind,status,shared_at"), { kind: "client", orgId: space.org_id, spaceId: space.id }, userId).not("shared_at", "is", null).order("shared_at", { ascending: false }).limit(100),
    applyScope(db.from("client_share_items").select("id,request_id,snapshot,decision,decision_comment"), { kind: "client", orgId: space.org_id, spaceId: space.id }, userId).limit(1000),
    db.from("tasks").select("id,title").eq("org_id", space.org_id).eq("space_id", space.id).eq("client_visible", true).is("archived_at", null).limit(100),
    db.from("space_docs").select("id,title,body").eq("org_id", space.org_id).eq("space_id", space.id).eq("client_visible", true).is("archived_at", null).limit(100),
    db.from("channels").select("id,name").eq("org_id", space.org_id).eq("space_id", space.id).is("archived_at", null).limit(20),
  ]);
  for (const result of [requests, items, tasks, docs, channels]) if (result.error) throw new Error("Shared portal items are unavailable.");
  const admin = (await import("@/integrations/supabase/client.server")).supabaseAdmin;
  async function logo(path: string | null | undefined) {
    if (!path) return null;
    const { data } = await admin.storage.from("workspace-files").createSignedUrl(path, 600);
    if (!data) return null;
    const base = process.env["VITE_SUPABASE_URL"];
    if (!base) return data.signedUrl;
    const url = new URL(data.signedUrl), browser = new URL(base);
    url.protocol = browser.protocol; url.host = browser.host;
    url.pathname = `${browser.pathname.replace(/\/$/, "")}${url.pathname}`;
    return url.toString();
  }
  // Only branding fields of the agency owner, never their profile/contact details.
  const { data: profile } = agency ? await admin.from("profiles").select("agency_name,brand_color,brand_logo_url").eq("id", agency.created_by).maybeSingle() : { data: null };
  const [clientLogo, agencyLogo] = await Promise.all([logo(space.brand_logo_path), logo(agency?.brand_logo_path)]);
  const branding = resolveReportBranding({ name: space.name, color: space.brand_color, logoUrl: clientLogo }, { name: agency?.name, color: agency?.brand_color, logoUrl: agencyLogo }, { name: profile?.agency_name, color: profile?.brand_color, logoUrl: profile?.brand_logo_url });
  const channel = channels.data?.[0];
  const { data: messages } = channel ? await db.from("messages").select("id,body,author_id,created_at").eq("channel_id", channel.id).is("deleted_at", null).is("parent_id", null).order("created_at", { ascending: false }).limit(50) : { data: [] };
  const { loadClientReports } = await import("./client-reports.server");
  const reports = await loadClientReports(db, userId, space.org_id, space.id);
  const hostBrand = await brandingForHost(admin, host, space.org_id);
  return { space, agencyName: hostBrand?.name ?? agency?.name ?? "Agency", agencyLogo: hostBrand ? hostBrand.logoUrl : agencyLogo, branding, reports, requests: requests.data ?? [], items: items.data ?? [], tasks: tasks.data ?? [], docs: docs.data ?? [], channel: channel ?? null, messages: (messages ?? []).reverse() };
}