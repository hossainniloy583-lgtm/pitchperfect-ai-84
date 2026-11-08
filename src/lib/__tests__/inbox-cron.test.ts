import { afterEach, describe, expect, it, vi } from "vitest";

const rpc = vi.fn(async () => ({ data: 3, error: null }));
vi.mock("@/integrations/supabase/client.server", () => ({ supabaseAdmin: { rpc } }));

type Handler = (ctx: { request: Request }) => Promise<Response>;
async function handler() {
  const { Route } = await import("@/routes/api/public/inbox-due-runner");
  return (Route.options as unknown as { server: { handlers: { POST: Handler } } }).server.handlers.POST;
}

describe("due-reminder job", () => {
  const original = process.env["LOVABLE_CRON_SECRET"];
  afterEach(() => { process.env["LOVABLE_CRON_SECRET"] = original; rpc.mockClear(); });

  it("refuses calls without the cron secret and never runs the job", async () => {
    process.env["LOVABLE_CRON_SECRET"] = "test-secret";
    const post = await handler();
    expect((await post({ request: new Request("http://x/api/public/inbox-due-runner", { method: "POST" }) })).status).toBe(401);
    expect((await post({ request: new Request("http://x/api/public/inbox-due-runner", { method: "POST", headers: { authorization: "Bearer wrong" } }) })).status).toBe(401);
    expect(rpc).not.toHaveBeenCalled();
  });
  it("runs the idempotent database job with the correct secret", async () => {
    process.env["LOVABLE_CRON_SECRET"] = "test-secret";
    const post = await handler();
    const res = await post({ request: new Request("http://x/api/public/inbox-due-runner", { method: "POST", headers: { authorization: "Bearer test-secret" } }) });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, created: 3 });
    expect(rpc).toHaveBeenCalledWith("inbox_due_reminders", { _limit: 5000 });
  });
});
