import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";

/** Shared by work-live and the one-off leftover cleanup. Never throws before attempting organization deletion. */
export async function cleanupWorkFixtureOrgs(admin: SupabaseClient<Database>, orgIds: string[], objects: string[] = []) {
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
  const { error: orgError } = await admin.from("orgs").delete().in("id", orgIds);
  if (orgError) errors.push(orgError.message);
  const { data: remaining, error: readError } = await admin.from("orgs").select("id").in("id", orgIds);
  if (readError) errors.push(readError.message);
  if (remaining?.length) errors.push(`${remaining.length} fixture organizations remain`);
  if (errors.length) throw new Error(errors.join("; "));
}
