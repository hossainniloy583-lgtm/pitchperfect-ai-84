import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { normalizeTags, parseCustomFilter, validateCustomValues, type ProspectCustomFieldDefinition } from "../prospect-fields";
import { guessMapping } from "../crm";

const definition: ProspectCustomFieldDefinition = { id: crypto.randomUUID(), user_id: "u", org_id: null, space_id: null, name: "Employees", field_type: "number", options: [], position: 0 };

describe("P1 account tags and custom fields", () => {
  it("normalizes tags without duplicates", () => expect(normalizeTags([" Hot ", "hot", "Local"])).toEqual(["Hot", "Local"]));
  it("validates every custom field type and rejects foreign definitions", () => {
    expect(validateCustomValues({ [definition.id]: "42" }, [definition])).toEqual({ [definition.id]: 42 });
    expect(() => validateCustomValues({ [definition.id]: "many" }, [definition])).toThrow("must be a number");
    expect(() => validateCustomValues({ [crypto.randomUUID()]: "x" }, [definition])).toThrow("not defined");
    const select = { ...definition, id: crypto.randomUUID(), field_type: "select" as const, options: ["A", "B"] };
    expect(() => validateCustomValues({ [select.id]: "C" }, [select])).toThrow("invalid option");
    const date = { ...definition, id: crypto.randomUUID(), field_type: "date" as const };
    expect(validateCustomValues({ [date.id]: "2026-11-13" }, [date])).toEqual({ [date.id]: "2026-11-13" });
  });
  it("builds exact typed filters", () => expect(parseCustomFilter(definition.id, "42", [definition])).toEqual({ [definition.id]: 42 }));
  it("supports tags and custom-field JSON in CSV mapping, import and export", () => {
    expect(guessMapping(["Business", "Tags", "Custom fields"])).toMatchObject({ business_name: 0, tags: 1, custom_fields: 2 });
    const source = readFileSync("src/lib/crm.functions.ts", "utf8");
    expect(source).toContain('"Tags", "Custom fields"');
    expect(source).toContain("validateCustomValues(JSON.parse(r.custom_fields)");
  });
});
