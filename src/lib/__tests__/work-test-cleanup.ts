import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";

type OrgOwnedTable =
  | "prospect_saved_views" | "prospect_tags" | "prospect_custom_field_definitions" | "notifications"
  | "org_telegram_notifications" | "org_telegram_link_codes" | "org_telegram_links"
  | "org_webhook_delivery_logs" | "org_webhook_dispatches" | "org_webhook_events" | "org_webhook_endpoints" | "org_api_key_usage" | "org_api_keys"
  | "agent_tasks" | "agent_messages" | "agent_artifacts" | "agent_missions" | "agent_routines"
  | "hubspot_sync_logs" | "hubspot_external_ids" | "hubspot_oauth_states" | "hubspot_sync_mappings" | "hubspot_credentials" | "hubspot_connections"
  | "sender_identities" | "agency_portal_domains" | "suppression_entries"
  | "verifications" | "proof_items" | "signals" | "signal_monitors" | "desk_alerts" | "offers"
  | "lead_chats" | "leads" | "lead_search_jobs" | "import_runs" | "outreach_messages"
  | "prospect_activities" | "prospect_notes" | "deals" | "contacts" | "analyses" | "prospects";

// Several Rover and A4b rows deliberately RESTRICT organization deletion. Remove only rows belonging to the
// explicitly supplied fixture organizations, in dependency order; all other organizations remain untouched.
const ORG_CLEANUP_ORDER: OrgOwnedTable[] = [
  "prospect_saved_views", "prospect_tags", "prospect_custom_field_definitions", "notifications",
  "org_telegram_notifications", "org_telegram_link_codes", "org_telegram_links",
  "org_webhook_delivery_logs", "org_webhook_dispatches", "org_webhook_events", "org_webhook_endpoints", "org_api_keys",
  "agent_tasks", "agent_messages", "agent_artifacts", "agent_missions", "agent_routines",
  "hubspot_sync_logs", "hubspot_external_ids", "hubspot_oauth_states", "hubspot_sync_mappings", "hubspot_credentials", "hubspot_connections",
  "sender_identities", "agency_portal_domains", "suppression_entries",
  "verifications", "proof_items", "signals", "signal_monitors", "desk_alerts", "offers",
  "lead_chats", "leads", "lead_search_jobs", "import_runs", "outreach_messages",
  "prospect_activities", "prospect_notes", "deals", "contacts", "analyses", "prospects",
  // Audit rows cascade with the fixture org; its guard allows teardown but no direct deletion.
];

/** Shared by live tests, global teardown and browser-fixture cleanup. Never throws before attempting org deletion. */
export async function cleanupWorkFixtureOrgs(admin: SupabaseClient<Database>, orgIds: string[], objects: string[] = []) {
  if (!orgIds.length) return;
  const errors: string[] = [];
  if (objects.length) {
    const { error } = await admin.storage.from("workspace-files").remove(objects);
    if (error) errors.push(error.message);
  }
  const { data: tasks, error: taskError } = await admin.from("tasks").select("id").in("org_id", orgIds);
  if (taskError) errors.push(taskError.message);
  const taskIds = (tasks ?? []).map(task => task.id);
  if (taskIds.length) {
    // Assignment activity needs its parent task, so remove these before cascading the organizations.
    const { error } = await admin.from("task_assignees").delete().in("task_id", taskIds);
    if (error) errors.push(error.message);
  }
  const { data: missions, error: missionReadError } = await admin.from("agent_missions").select("id").in("org_id", orgIds);
  if (missionReadError) errors.push(missionReadError.message);
  const missionIds = (missions ?? []).map(mission => mission.id);
  if (missionIds.length) {
    // Step reservations reference missions without ON DELETE CASCADE and have no organization column.
    const { error } = await admin.from("agent_step_reservations").delete().in("mission_id", missionIds);
    if (error) errors.push(error.message);
  }
  const { data: apiKeys, error: apiKeyReadError } = await admin.from("org_api_keys").select("id").in("org_id", orgIds);
  if (apiKeyReadError) errors.push(apiKeyReadError.message);
  const apiKeyIds = (apiKeys ?? []).map(key => key.id);
  if (apiKeyIds.length) {
    // Per-minute usage references the key, not the organization directly.
    const { error } = await admin.from("org_api_key_usage").delete().in("key_id", apiKeyIds);
    if (error) errors.push(error.message);
  }
  for (const table of ORG_CLEANUP_ORDER) {
    const { error } = await admin.from(table).delete().in("org_id", orgIds);
    if (error) errors.push(`${table}: ${error.message}`);
  }
  const { error: orgError } = await admin.from("orgs").delete().in("id", orgIds);
  if (orgError) errors.push(orgError.message);
  const { data: remaining, error: readError } = await admin.from("orgs").select("id").in("id", orgIds);
  if (readError) errors.push(readError.message);
  if (remaining?.length) errors.push(`${remaining.length} fixture organizations remain`);
  if (errors.length) throw new Error(errors.join("; "));
}
