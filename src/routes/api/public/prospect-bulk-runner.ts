import { createFileRoute } from "@tanstack/react-router";
import { authenticateCronRequest } from "@/integrations/supabase/cron-auth";

export const Route = createFileRoute("/api/public/prospect-bulk-runner")({
  server: { handlers: { POST: async ({ request }) => {
    const denied = await authenticateCronRequest(request);
    if (denied) return denied;
    const { runDueProspectBulkJobs } = await import("@/lib/prospect-bulk.server");
    const results = await runDueProspectBulkJobs();
    return Response.json({ ok: true, processed: results.length });
  } } },
});
