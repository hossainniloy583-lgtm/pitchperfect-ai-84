import { createFileRoute } from "@tanstack/react-router";
import { authenticateCronRequest } from "@/integrations/supabase/cron-auth";

// Daily scheduler for approved signal monitors. Called once a day by the platform scheduler with the
// server-only cron secret. It only checks monitors the user turned on,
// never sends, deletes or charges anything.
export const Route = createFileRoute("/api/public/desk-runner")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const denied = await authenticateCronRequest(request);
        if (denied) return denied;
        const { runDueMonitors } = await import("@/lib/desk.server");
        const results = await runDueMonitors();
        return Response.json({ ok: true, checked: results.length, signals: results.reduce((n, r) => n + r.signals, 0) });
      },
    },
  },
});
