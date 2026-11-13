import { z } from "zod";

export const CUSTOM_FIELD_TYPES = ["text", "number", "date", "select"] as const;
export type CustomFieldType = (typeof CUSTOM_FIELD_TYPES)[number];
export type ProspectCustomFieldDefinition = {
  id: string; user_id: string; org_id: string | null; space_id: string | null;
  name: string; field_type: CustomFieldType; options: string[]; position: number;
};
export type ProspectTag = { id: string; user_id: string; org_id: string | null; space_id: string | null; name: string };

export function normalizeTags(tags: string[]): string[] {
  const seen = new Set<string>();
  for (const tag of tags.map((value) => value.trim().slice(0, 60)).filter(Boolean).slice(0, 20)) seen.add(tag.toLocaleLowerCase());
  return tags.map((value) => value.trim().slice(0, 60)).filter((value) => {
    const key = value.toLocaleLowerCase();
    if (!value || !seen.has(key)) return false;
    seen.delete(key);
    return true;
  }).slice(0, 20);
}

export const customFieldInput = z.object({
  id: z.string().uuid().optional(), name: z.string().trim().min(1).max(80),
  fieldType: z.enum(CUSTOM_FIELD_TYPES), options: z.array(z.string().trim().min(1).max(100)).max(30).default([]),
}).superRefine((value, ctx) => {
  if (value.fieldType === "select" && !value.options.length) ctx.addIssue({ code: "custom", message: "Add at least one option." });
  if (value.fieldType !== "select" && value.options.length) ctx.addIssue({ code: "custom", message: "Only select fields have options." });
});

export function validateCustomValues(values: Record<string, unknown>, definitions: ProspectCustomFieldDefinition[]): Record<string, string | number> {
  const byId = new Map(definitions.map((definition) => [definition.id, definition]));
  const clean: Record<string, string | number> = {};
  for (const [id, raw] of Object.entries(values).slice(0, 50)) {
    const definition = byId.get(id);
    if (!definition) throw new Error("A custom field is not defined in this account.");
    if (raw === null || raw === undefined || raw === "") continue;
    if (definition.field_type === "number") {
      const value = typeof raw === "number" ? raw : Number(raw);
      if (!Number.isFinite(value) || Math.abs(value) > 1e12) throw new Error(`${definition.name} must be a number.`);
      clean[id] = value;
    } else {
      const value = String(raw).trim().slice(0, 2000);
      if (definition.field_type === "date" && !/^\d{4}-\d{2}-\d{2}$/.test(value)) throw new Error(`${definition.name} must be a date.`);
      if (definition.field_type === "select" && !definition.options.includes(value)) throw new Error(`${definition.name} has an invalid option.`);
      clean[id] = value;
    }
  }
  return clean;
}

export function parseCustomFilter(fieldId: string, raw: string, definitions: ProspectCustomFieldDefinition[]): Record<string, string | number> | null {
  if (!fieldId || !raw) return null;
  const definition = definitions.find((item) => item.id === fieldId);
  if (!definition) return null;
  return validateCustomValues({ [fieldId]: raw }, [definition]);
}

export function tryParseCustomFilter(fieldId: string, raw: string, definitions: ProspectCustomFieldDefinition[]): Record<string, string | number> | null {
  try { return parseCustomFilter(fieldId, raw, definitions); } catch { return null; }
}
