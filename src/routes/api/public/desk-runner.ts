import { createFileRoute } from "@tanstack/react-router";

// Daily scheduler for approved signal monitors. Called by pg_cron with the private runner token
// (same token as the agents runner, stored server-side). It only checks monitors the user turned on,
// never sends, deletes or charges anything.
export const Route = createFileRoute("/api/public/desk-runner")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const token = /^Bearer ([a-f0-9]{64})$/.exec(request.headers.get("authorization") ?? "")?.[1];
        if (!token) return new Response("Unauthorized", { status: 401 });
        const { supabaseAdmin: db } = await import("@/integrations/supabase/client.server");
        const { data: cfg } = await db.from("agent_runner_config").select("token").eq("id", 1).maybeSingle();
        const { timingSafeEqual } = await import("node:crypto");
        const a = Buffer.from(token);
        const b = Buffer.from(cfg?.token ?? "");
        if (a.length !== b.length || !timingSafeEqual(a, b)) return new Response("Unauthorized", { status: 401 });
        const { runDueMonitors } = await import("@/lib/desk.server");
        const results = await runDueMonitors();
        return Response.json({ ok: true, checked: results.length, signals: results.reduce((n, r) => n + r.signals, 0) });
      },
    },
  },
});
