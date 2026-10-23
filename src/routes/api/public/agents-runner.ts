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

        // Recover steps left "running" by an interrupted worker.
        const stale = new Date(Date.now() - 6 * 60_000).toISOString();
        await db.from("agent_tasks").update({ status: "queued" }).eq("status", "running").lt("updated_at", stale);

        const since = new Date(Date.now() - 24 * 3600_000).toISOString();
        const { data: missions } = await db
          .from("agent_missions")
          .select("id,user_id")
          .eq("status", "running")
          .gte("updated_at", since)
          .order("updated_at")
          .limit(10);

        const { runTick } = await import("@/lib/agents/agents.server");
        const started = Date.now();
        let active = [...(missions ?? [])];
        let ticks = 0;
        while (active.length && Date.now() - started < BUDGET_MS) {
          const still: typeof active = [];
          for (const m of active) {
            if (Date.now() - started >= BUDGET_MS) { still.push(m); continue; }
            try {
              const r = await runTick(m.user_id, m.id);
              ticks++;
              if (r.state === "running" || r.state === "retry") still.push(m);
              if (r.state === "completed") await db.from("agent_missions").update({ completion_unseen: true }).eq("id", m.id);
            } catch (err) {
              console.error("[agents-runner] tick failed", m.id, err);
            }
          }
          active = still;
        }
        // Chain another run while missions still have queued work (no polling when idle).
        if (active.length) await db.rpc("wake_agent_runner");
        return Response.json({ ok: true, missions: missions?.length ?? 0, ticks });
      },
    },
  },
});
