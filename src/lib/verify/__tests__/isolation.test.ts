import { it, expect } from "vitest";
import { createClient } from "@supabase/supabase-js";
const session = process.env["LOVABLE_BROWSER_SUPABASE_SESSION_JSON"];
it.skipIf(!session)("verifications and findings are owner-only and client writes are refused", async () => {
  const parsed = JSON.parse(session!) as { access_token: string; user: { id: string } };
  const { supabaseAdmin: sb } = await import("@/integrations/supabase/client.server");
  const url = import.meta.env["VITE_SUPABASE_URL"], key = import.meta.env["VITE_SUPABASE_PUBLISHABLE_KEY"];
  const client = createClient(url, key, { auth: { persistSession: false }, global: { headers: { Authorization: `Bearer ${parsed.access_token}` } } });
  const owner = parsed.user.id, foreign = crypto.randomUUID(), fv = crypto.randomUUID(), ov = crypto.randomUUID();
  const row = (id: string, user_id: string) => ({ id, user_id, source_kind: "outreach_message", source_id: crypto.randomUUID(), kind: "email", body_hash: "fixture", verdict: "pass" });
  try {
    expect((await sb.from("verifications").insert([row(fv, foreign), row(ov, owner)])).error).toBeNull();
    expect((await sb.from("verification_findings").insert([{ verification_id: fv, user_id: foreign, rule: "x", severity: "warning", origin: "rule" }, { verification_id: ov, user_id: owner, rule: "x", severity: "warning", origin: "rule" }])).error).toBeNull();
    expect((await client.from("verifications").select("id").eq("id", fv)).data).toEqual([]);
    expect((await client.from("verification_findings").select("id").eq("verification_id", fv)).data).toEqual([]);
    expect((await client.from("verifications").select("id").eq("id", ov)).data).toEqual([{ id: ov }]);
    expect((await client.from("verifications").insert(row(crypto.randomUUID(), owner))).error?.code).toBe("42501");
    expect((await client.from("verifications").update({ verdict: "pass" }).eq("id", ov)).error?.code).toBe("42501");
    expect((await client.from("verification_findings").update({ resolved: "overruled" }).eq("verification_id", ov)).error?.code).toBe("42501");
    // Database also refuses a critical overrule even for the service role.
    const crit = await sb.from("verification_findings").insert({ verification_id: ov, user_id: owner, rule: "x", severity: "critical", origin: "rule", resolved: "overruled", overrule_reason: "long enough reason" });
    expect(crit.error).not.toBeNull();
  } finally {
    await sb.from("verifications").delete().in("id", [fv, ov]);
  }
}, 30000);
