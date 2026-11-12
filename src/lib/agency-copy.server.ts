// Agency A1: explicit copies of personal offers / proof / confirmed knowledge into one client account.
// Reads only the caller's own personal rows; writes copies with that client's org_id/space_id (service role, after resolveScope).
import { applyScope, scopedInsertValues, type Resolved } from "./rover-scope.server";
import { PERSONAL } from "./rover-scope";

export async function copyToClient(r: Resolved, want: { offers: boolean; proof: boolean; knowledge: boolean }) {
  if (r.scope.kind !== "client") throw new Error("Choose a client account.");
  const { orgId, spaceId } = r.scope;
  const uid = r.userId;
  const owner = scopedInsertValues(r.scope, uid); // the client's org/space, created by the caller
  const { supabaseAdmin: db } = await import("@/integrations/supabase/client.server");
  const out = { offers: 0, proof: 0, knowledge: 0, skippedFiles: 0 };

  if (want.offers) {
    const { data: rows } = await applyScope(db.from("offers").select("id,title,status,fields,schema_version,template_id"), PERSONAL, uid).is("workspace_id", null).eq("is_current", true).neq("status", "archived").limit(200);
    const { data: done } = await applyScope(db.from("offers").select("copied_from"), r.scope, uid).not("copied_from", "is", null);
    const seen = new Set((done ?? []).map((d) => d.copied_from));
    const copies = (rows ?? []).filter((o) => !seen.has(o.id)).map((o) => ({
      ...owner, lineage_id: crypto.randomUUID(), version: 1, is_current: true,
      status: o.status, title: o.title, fields: o.fields, schema_version: o.schema_version, template_id: o.template_id, copied_from: o.id,
    }));
    if (copies.length) {
      const { error } = await db.from("offers").insert(copies);
      if (error) throw new Error("Could not copy your offers.");
    }
    out.offers = copies.length;
  }

  if (want.proof) {
    const { data: rows } = await applyScope(db.from("proof_items").select("id,kind,title,detail,metric,source_url,file_path,verified_at"), PERSONAL, uid).is("workspace_id", null).limit(500);
    const { data: done } = await applyScope(db.from("proof_items").select("copied_from"), r.scope, uid).not("copied_from", "is", null);
    const seen = new Set((done ?? []).map((d) => d.copied_from));
    // Private proof files stay in the creator's own folder; copies carry the text and public link only.
    const copies = (rows ?? []).filter((p) => !seen.has(p.id)).map((p) => {
      if (p.file_path) out.skippedFiles++;
      return { ...owner, kind: p.kind, title: p.title, detail: p.detail, metric: p.metric, source_url: p.source_url, file_path: null, verified_at: p.verified_at, copied_from: p.id };
    });
    if (copies.length) {
      const { error } = await db.from("proof_items").insert(copies);
      if (error) throw new Error("Could not copy your proof.");
    }
    out.proof = copies.length;
  }

  if (want.knowledge) {
    if (!["owner", "admin"].includes(r.role ?? "")) throw new Error("Only workspace owners and admins can add team knowledge.");
    const { data: facts } = await db.from("business_facts").select("id,section,label,value,quote").eq("user_id", uid).is("workspace_id", null).eq("status", "confirmed").is("forgotten_at", null).limit(300);
    const { data: done } = await db.from("business_facts").select("published_from").eq("org_id", orgId).eq("space_id", spaceId).not("published_from", "is", null);
    const seen = new Set((done ?? []).map((d) => d.published_from));
    const now = new Date().toISOString();
    const copies = (facts ?? []).filter((f) => !seen.has(f.id)).map((f) => ({
      user_id: null, org_id: orgId, space_id: spaceId, section: f.section, label: f.label, value: f.value, quote: f.quote,
      source_kind: "manual", source_ref: "copied from personal knowledge", status: "confirmed", confirmed_at: now, checked_at: now,
      published_from: f.id, created_by: uid, reviewed_by: uid,
    }));
    if (copies.length) {
      const { error } = await db.from("business_facts").insert(copies as never);
      if (error) throw new Error("Could not copy your knowledge.");
    }
    out.knowledge = copies.length;
  }

  if (out.offers + out.proof + out.knowledge > 0) {
    await db.from("space_activity").insert({ org_id: orgId, space_id: spaceId, actor_id: uid, detail: `Copied ${out.offers} offers, ${out.proof} proof items and ${out.knowledge} facts from personal` });
  }
  return out;
}
