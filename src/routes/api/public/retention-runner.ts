import { createFileRoute } from "@tanstack/react-router";
import { authenticateCronRequest } from "@/integrations/supabase/cron-auth";

export const Route = createFileRoute("/api/public/retention-runner")({
  server: { handlers: { POST: async ({ request }) => {
    const denied = await authenticateCronRequest(request);
    if (denied) return denied;
    const body = await request.json().catch(() => ({})) as { batch?: number };
    const batch = Math.max(1, Math.min(500, Math.floor(body.batch ?? 500)));
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data, error } = await supabaseAdmin.rpc("run_org_retention", { _batch: batch });
    if (error) return Response.json({ ok: false }, { status: 500 });
    return Response.json({ ok: true, counts: data });
  } } },
});
