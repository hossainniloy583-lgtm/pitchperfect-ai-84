import { createFileRoute } from "@tanstack/react-router";
import { authenticateCronRequest } from "@/integrations/supabase/cron-auth";

// Hourly scheduler for task due reminders. Requires the server-only cron secret.
// Creates at most one "due" inbox item per task, per assignee, per local day; never sends email.
export const Route = createFileRoute("/api/public/inbox-due-runner")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const denied = await authenticateCronRequest(request);
        if (denied) return denied;
        const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
        const { data, error } = await supabaseAdmin.rpc("inbox_due_reminders", { _limit: 5000 });
        if (error) return Response.json({ ok: false }, { status: 500 });
        return Response.json({ ok: true, created: data ?? 0 });
      },
    },
  },
});
