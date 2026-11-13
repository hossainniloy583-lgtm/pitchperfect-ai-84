import { describe, expect, it } from "vitest";
import { FULL_COUNTRIES, normalizeCountry, normalizeIndustry, normalizeProspectFields, taxonomySuggestions } from "../prospect-taxonomy";

describe("clean prospect data", () => {
  it("normalizes known industry case and plurals without deleting unusual values", () => {
    expect(normalizeIndustry(" restaurants ")).toBe("Restaurant");
    expect(normalizeIndustry("CAFE")).toBe("Cafe");
    expect(normalizeIndustry("Test")).toBe("Test");
  });
  it("offers the full country list and normalizes aliases and case", () => {
    expect(FULL_COUNTRIES.length).toBeGreaterThanOrEqual(240);
    expect(normalizeCountry("USA")).toBe("United States");
    expect(normalizeCountry("bangladesh")).toBe("Bangladesh");
  });
  it("stores only a normalized website domain", () => {
    expect(normalizeProspectFields({ website: "https://WWW.Example.com/path?q=1" }).website).toBe("example.com");
    expect(normalizeProspectFields({ website: "not a website" }).website).toBeNull();
  });
  it("combines account values with normalized suggestions without duplicates", () => {
    expect(taxonomySuggestions(["Restaurant", "Custom Trade"], ["Restaurant", "Cafe"])).toEqual(["Cafe", "Custom Trade", "Restaurant"]);
  });
});
