import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { z } from "zod";
import { scopeInput } from "./rover-scope";
import { customFieldInput, normalizeTags, validateCustomValues, type ProspectCustomFieldDefinition, type ProspectTag } from "./prospect-fields";

const scoped = z.object({ scope: scopeInput });
const manager = (role: string | null) => ["owner", "admin", "manager"].includes(role ?? "");

export const listProspectFields = createServerFn({ method: "GET" }).middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => scoped.parse(input))
  .handler(async ({ data, context }) => {
    const { resolveScope, applyScope } = await import("./rover-scope.server");
    const r = await resolveScope(context, data.scope, "read");
    const [tags, definitions] = await Promise.all([
      applyScope(r.read.from("prospect_tags").select("*"), r.scope, r.userId).order("name"),
      applyScope(r.read.from("prospect_custom_field_definitions").select("*"), r.scope, r.userId).order("position").order("name"),
    ]);
    if (tags.error || definitions.error) throw new Error("Could not load tags and custom fields.");
    return { tags: (tags.data ?? []) as ProspectTag[], definitions: ((definitions.data ?? []) as unknown as ProspectCustomFieldDefinition[]) };
  });

export const saveProspectTag = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({ id: z.string().uuid().optional(), name: z.string().trim().min(1).max(60), scope: scopeInput }).parse(input))
  .handler(async ({ data, context }) => {
    const { resolveScope } = await import("./rover-scope.server");
    const r = await resolveScope(context, data.scope, "edit");
    if (r.scope.kind === "client" && !manager(r.role)) throw new Error("Only owners, admins and managers manage tags.");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const values = { user_id: r.userId, org_id: r.scope.kind === "client" ? r.scope.orgId : null, space_id: r.scope.kind === "client" ? r.scope.spaceId : null, name: data.name };
    if (data.id) {
      let query = supabaseAdmin.from("prospect_tags").update({ name: data.name }).eq("id", data.id);
      query = r.scope.kind === "client" ? query.eq("org_id", r.scope.orgId).eq("space_id", r.scope.spaceId) : query.eq("user_id", r.userId).is("org_id", null);
      const { error } = await query;
      if (error) throw new Error("Could not save this tag. Choose a unique name.");
    } else {
      const { error } = await supabaseAdmin.from("prospect_tags").insert(values);
      if (error) throw new Error("Could not save this tag. Choose a unique name.");
    }
    return { ok: true };
  });

export const deleteProspectTag = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({ id: z.string().uuid(), name: z.string().max(60), scope: scopeInput }).parse(input))
  .handler(async ({ data, context }) => {
    const { resolveScope, applyScope } = await import("./rover-scope.server");
    const r = await resolveScope(context, data.scope, "edit");
    if (r.scope.kind === "client" && !manager(r.role)) throw new Error("Only owners, admins and managers manage tags.");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    let query = supabaseAdmin.from("prospect_tags").delete().eq("id", data.id);
    query = r.scope.kind === "client" ? query.eq("org_id", r.scope.orgId).eq("space_id", r.scope.spaceId) : query.eq("user_id", r.userId).is("org_id", null);
    const { error } = await query;
    if (error) throw new Error("Could not delete this tag.");
    const { data: prospects } = await applyScope(r.read.from("prospects").select("id,tags").contains("tags", [data.name]), r.scope, r.userId);
    for (const prospect of prospects ?? []) await applyScope(r.write.from("prospects").update({ tags: (prospect.tags as string[]).filter((tag) => tag !== data.name) }).eq("id", prospect.id), r.scope, r.userId);
    return { ok: true };
  });

export const saveProspectCustomField = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => customFieldInput.and(z.object({ scope: scopeInput })).parse(input))
  .handler(async ({ data, context }) => {
    const { resolveScope } = await import("./rover-scope.server");
    const r = await resolveScope(context, data.scope, "edit");
    if (r.scope.kind === "client" && !manager(r.role)) throw new Error("Only owners, admins and managers manage custom fields.");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const values = { user_id: r.userId, org_id: r.scope.kind === "client" ? r.scope.orgId : null, space_id: r.scope.kind === "client" ? r.scope.spaceId : null, name: data.name, field_type: data.fieldType, options: data.options, updated_at: new Date().toISOString() };
    const query = data.id ? supabaseAdmin.from("prospect_custom_field_definitions").update(values).eq("id", data.id) : supabaseAdmin.from("prospect_custom_field_definitions").insert(values);
    const scopedQuery = r.scope.kind === "client" ? query.eq("org_id", r.scope.orgId).eq("space_id", r.scope.spaceId) : query.eq("user_id", r.userId).is("org_id", null);
    const { error } = await scopedQuery;
    if (error) throw new Error("Could not save this field. Choose a unique name.");
    return { ok: true };
  });

export const deleteProspectCustomField = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({ id: z.string().uuid(), scope: scopeInput }).parse(input))
  .handler(async ({ data, context }) => {
    const { resolveScope } = await import("./rover-scope.server");
    const r = await resolveScope(context, data.scope, "edit");
    if (r.scope.kind === "client" && !manager(r.role)) throw new Error("Only owners, admins and managers manage custom fields.");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    let query = supabaseAdmin.from("prospect_custom_field_definitions").delete().eq("id", data.id);
    query = r.scope.kind === "client" ? query.eq("org_id", r.scope.orgId).eq("space_id", r.scope.spaceId) : query.eq("user_id", r.userId).is("org_id", null);
    const { error } = await query;
    if (error) throw new Error("Could not delete this field.");
    return { ok: true };
  });

export const saveProspectFieldValues = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({ prospectId: z.string().uuid(), tags: z.array(z.string().max(60)).max(20), values: z.record(z.string().uuid(), z.unknown()), scope: scopeInput }).parse(input))
  .handler(async ({ data, context }) => {
    const { resolveScope, applyScope, prospectInScope } = await import("./rover-scope.server");
    const r = await resolveScope(context, data.scope, "edit");
    await prospectInScope(r, data.prospectId, "id");
    const [tags, definitions] = await Promise.all([
      applyScope(r.read.from("prospect_tags").select("name"), r.scope, r.userId),
      applyScope(r.read.from("prospect_custom_field_definitions").select("*"), r.scope, r.userId),
    ]);
    const allowed = new Set((tags.data ?? []).map((tag: { name: string }) => tag.name.toLocaleLowerCase()));
    const cleanTags = normalizeTags(data.tags);
    if (cleanTags.some((tag) => !allowed.has(tag.toLocaleLowerCase()))) throw new Error("Choose tags from this account's tag list.");
    const values = validateCustomValues(data.values, (definitions.data ?? []) as unknown as ProspectCustomFieldDefinition[]);
    const { error } = await applyScope(r.write.from("prospects").update({ tags: cleanTags, custom_fields: values }).eq("id", data.prospectId), r.scope, r.userId);
    if (error) throw new Error("Could not save tags and custom fields.");
    return { ok: true };
  });
