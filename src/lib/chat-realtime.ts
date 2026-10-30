import { supabase } from "@/integrations/supabase/client";

/** Mount once in the future chat view; notices contain no channel IDs or bodies. */
export async function subscribeChatChanges(onChange: () => void) {
  const { data, error } = await supabase.auth.getSession();
  if (error || !data.session) throw new Error("Sign in required.");
  await supabase.realtime.setAuth(data.session.access_token);
  const subscription = supabase.channel(`workspace-chat:${data.session.user.id}`, { config: { private: true } })
    .on("broadcast", { event: "chat_changed" }, onChange).subscribe();
  return () => supabase.removeChannel(subscription);
}