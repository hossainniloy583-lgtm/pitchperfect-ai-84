import { createFileRoute } from "@tanstack/react-router";
import { authenticateCronRequest } from "@/integrations/supabase/cron-auth";

export const Route = createFileRoute("/api/public/webhook-runner")({
  server: { handlers: { POST: async ({ request }) => {
    const denied = await authenticateCronRequest(request);
    if (denied) return denied;
    const serverSecret = process.env["SUPABASE_SERVICE_ROLE_KEY"];
    if (!serverSecret) return Response.json({ ok: false }, { status: 503 });
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { deliverOrgWebhooks } = await import("@/lib/org-webhooks.server");
    try { return Response.json({ ok: true, counts: await deliverOrgWebhooks(supabaseAdmin, serverSecret) }); }
    catch { return Response.json({ ok: false }, { status: 500 }); }
  } } },
});
