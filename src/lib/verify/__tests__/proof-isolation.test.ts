import { it, expect } from "vitest";
import { createClient } from "@supabase/supabase-js";
const session = process.env["LOVABLE_BROWSER_SUPABASE_SESSION_JSON"];

it.skipIf(!session)("proof items, rules and proof files are owner-only; signed URLs expire", async () => {
  const parsed = JSON.parse(session!) as { access_token: string; user: { id: string } };
  const { supabaseAdmin: sb } = await import("@/integrations/supabase/client.server");
  const client = createClient(import.meta.env["VITE_SUPABASE_URL"], import.meta.env["VITE_SUPABASE_PUBLISHABLE_KEY"], { auth: { persistSession: false }, global: { headers: { Authorization: `Bearer ${parsed.access_token}` } } });
  const owner = parsed.user.id, foreign = crypto.randomUUID();
  const fp = crypto.randomUUID(), op = crypto.randomUUID(), fr = crypto.randomUUID();
  const foreignFile = `${foreign}/${crypto.randomUUID()}.png`, ownFile = `${owner}/${crypto.randomUUID()}.png`;
  const png = new Blob([new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10])], { type: "image/png" });
  try {
    expect((await sb.from("proof_items").insert([{ id: fp, user_id: foreign, kind: "client", title: "Foreign co" }, { id: op, user_id: owner, kind: "client", title: "Fixture co" }])).error).toBeNull();
    expect((await sb.from("verifier_rules").insert({ id: fr, user_id: foreign, kind: "no_emoji", severity: "warning" })).error).toBeNull();
    expect((await client.from("proof_items").select("id").eq("id", fp)).data).toEqual([]);
    expect((await client.from("proof_items").select("id").eq("id", op)).data).toEqual([{ id: op }]);
    expect((await client.from("verifier_rules").select("id").eq("id", fr)).data).toEqual([]);
    expect((await client.from("proof_items").insert({ user_id: owner, kind: "client", title: "Forged" })).error?.code).toBe("42501");
    expect((await client.from("verifier_rules").insert({ user_id: owner, kind: "no_emoji", severity: "warning" })).error?.code).toBe("42501");
    expect((await client.from("verifier_rulebooks").insert({ user_id: owner, version: 999, snapshot: {} })).error?.code).toBe("42501");

    // Storage: another account's file can't be read or signed; your own folder works.
    expect((await sb.storage.from("proof").upload(foreignFile, png, { contentType: "image/png" })).error).toBeNull();
    expect((await client.storage.from("proof").download(foreignFile)).data).toBeNull();
    expect((await client.storage.from("proof").createSignedUrl(foreignFile, 60)).data).toBeNull();
    expect((await client.storage.from("proof").upload(`${foreign}/x.png`, png, { contentType: "image/png" })).error).not.toBeNull();
    expect((await client.storage.from("proof").upload(ownFile, png, { contentType: "image/png" })).error).toBeNull();
    const signed = await client.storage.from("proof").createSignedUrl(ownFile, 1);
    expect(signed.data?.signedUrl).toBeTruthy();
    await new Promise((r) => setTimeout(r, 2500));
    expect((await fetch(signed.data!.signedUrl)).ok).toBe(false);
  } finally {
    await sb.storage.from("proof").remove([foreignFile, ownFile, `${foreign}/x.png`]);
    await sb.from("proof_items").delete().in("id", [fp, op]);
    await sb.from("verifier_rules").delete().eq("id", fr);
  }
}, 60000);
