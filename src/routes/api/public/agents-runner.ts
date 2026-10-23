import { createFileRoute } from "@tanstack/react-router";

// Background runner for Rover Team missions, woken by the database when a
// mission starts running, and it re-wakes itself while work remains. It only advances missions the user already started
// (status "running") — it never starts, approves or sends anything itself.
// Callers must present the private runner token stored server-side.
const BUDGET_MS = 45_000;

export const Route = createFileRoute("/api/public/agents-runner")({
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

        const {runBackground}=await import("@/lib/agents/background.server");
        return Response.json({ok:true,result:await runBackground()});
      },
    },
  },
});
