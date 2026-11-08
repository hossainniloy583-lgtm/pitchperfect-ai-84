import { supabase } from "@/integrations/supabase/client";
import { parseDocNotice, type DocNotice } from "./docs";

export type TaskNotice = { taskId?: string; spaceId?: string };

/** Mount once per workspace page; notices contain IDs only, never bodies. Chat, task and doc notices share one private topic. */
export async function subscribeChatChanges(onChange: () => void, onTask?: (notice: TaskNotice) => void, onDoc?: (notice: DocNotice) => void) {
  const { data, error } = await supabase.auth.getSession();
  if (error || !data.session) throw new Error("Sign in required.");
  await supabase.realtime.setAuth(data.session.access_token);
  const subscription = supabase.channel(`workspace-chat:${data.session.user.id}`, { config: { private: true } })
    .on("broadcast", { event: "chat_changed" }, onChange)
    .on("broadcast", { event: "task_changed" }, message => onTask?.(parseTaskNotice(message["payload"])))
    .on("broadcast", { event: "doc_changed" }, message => onDoc?.(parseDocNotice(message["payload"])))
    .subscribe();
  return () => supabase.removeChannel(subscription);
}

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export function parseTaskNotice(payload: unknown): TaskNotice {
  const p = (payload ?? {}) as Record<string, unknown>;
  const pick = (v: unknown) => (typeof v === "string" && uuid.test(v) ? v : undefined);
  const taskId = pick(p["taskId"]);
  const spaceId = pick(p["spaceId"]);
  return { ...(taskId ? { taskId } : {}), ...(spaceId ? { spaceId } : {}) };
}
