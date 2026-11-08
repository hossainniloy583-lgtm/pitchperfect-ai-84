import { supabase } from "@/integrations/supabase/client";
import { parseDocNotice, type DocNotice } from "./docs";
import { parseInboxNotice } from "./inbox";

export type TaskNotice = { taskId?: string; spaceId?: string };
export type WorkspaceListener = {
  chat?: () => void;
  task?: (notice: TaskNotice) => void;
  doc?: (notice: DocNotice) => void;
  inbox?: (notice: { notificationId?: string }) => void;
};

// One private per-user topic carries chat, task, doc and inbox notices (IDs only, never bodies).
// A single shared subscription fans out to every mounted listener, because Supabase returns the
// already-subscribed channel for a reused name and refuses new callbacks on it.
const listeners = new Set<WorkspaceListener>();
let shared: Promise<() => void> | null = null;

async function connect() {
  const { data, error } = await supabase.auth.getSession();
  if (error || !data.session) throw new Error("Sign in required.");
  await supabase.realtime.setAuth(data.session.access_token);
  const each = (fn: (l: WorkspaceListener) => void) => listeners.forEach(l => { try { fn(l); } catch { /* listener errors stay local */ } });
  const channel = supabase.channel(`workspace-chat:${data.session.user.id}`, { config: { private: true } })
    .on("broadcast", { event: "chat_changed" }, () => each(l => l.chat?.()))
    .on("broadcast", { event: "task_changed" }, message => { const n = parseTaskNotice(message["payload"]); each(l => l.task?.(n)); })
    .on("broadcast", { event: "doc_changed" }, message => { const n = parseDocNotice(message["payload"]); each(l => l.doc?.(n)); })
    .on("broadcast", { event: "inbox_changed" }, message => { const n = parseInboxNotice(message["payload"]); each(l => l.inbox?.(n)); })
    .subscribe();
  return () => { void supabase.removeChannel(channel); };
}

/** Mount from any workspace view; returns an unsubscribe. */
export async function subscribeWorkspaceNotices(listener: WorkspaceListener) {
  listeners.add(listener);
  if (!shared) shared = connect().catch(error => { shared = null; throw error; });
  try { await shared; } catch (error) { listeners.delete(listener); throw error; }
  return () => {
    listeners.delete(listener);
    if (!listeners.size && shared) { const current = shared; shared = null; void current.then(stop => stop()).catch(() => {}); }
  };
}

export function subscribeChatChanges(onChange: () => void, onTask?: (notice: TaskNotice) => void, onDoc?: (notice: DocNotice) => void) {
  return subscribeWorkspaceNotices({ chat: onChange, ...(onTask ? { task: onTask } : {}), ...(onDoc ? { doc: onDoc } : {}) });
}

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export function parseTaskNotice(payload: unknown): TaskNotice {
  const p = (payload ?? {}) as Record<string, unknown>;
  const pick = (v: unknown) => (typeof v === "string" && uuid.test(v) ? v : undefined);
  const taskId = pick(p["taskId"]);
  const spaceId = pick(p["spaceId"]);
  return { ...(taskId ? { taskId } : {}), ...(spaceId ? { spaceId } : {}) };
}
