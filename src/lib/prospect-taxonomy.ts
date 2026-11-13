import { INDUSTRIES } from "./prospectiq";
import { normalizeDomain } from "./lead-quality";

// ISO 3166-1 alpha-2 regions; Intl supplies the complete localized country names.
const REGION_CODES = "AD AE AF AG AI AL AM AO AQ AR AS AT AU AW AX AZ BA BB BD BE BF BG BH BI BJ BL BM BN BO BQ BR BS BT BV BW BY BZ CA CC CD CF CG CH CI CK CL CM CN CO CR CU CV CW CX CY CZ DE DJ DK DM DO DZ EC EE EG EH ER ES ET FI FJ FK FM FO FR GA GB GD GE GF GG GH GI GL GM GN GP GQ GR GS GT GU GW GY HK HM HN HR HT HU ID IE IL IM IN IO IQ IR IS IT JE JM JO JP KE KG KH KI KM KN KP KR KW KY KZ LA LB LC LI LK LR LS LT LU LV LY MA MC MD ME MF MG MH MK ML MM MN MO MP MQ MR MS MT MU MV MW MX MY MZ NA NC NE NF NG NI NL NO NP NR NU NZ OM PA PE PF PG PH PK PL PM PN PR PS PT PW PY QA RE RO RS RU RW SA SB SC SD SE SG SH SI SJ SK SL SM SN SO SR SS ST SV SX SY SZ TC TD TF TG TH TJ TK TL TM TN TO TR TT TV TW TZ UA UG UM US UY UZ VA VC VE VG VI VN VU WF WS YE YT ZA ZM ZW".split(" ");

const countryNames = new Intl.DisplayNames(["en"], { type: "region" });
export const FULL_COUNTRIES = REGION_CODES.map((code) => countryNames.of(code) ?? code).sort((a, b) => a.localeCompare(b));

const COUNTRY_ALIASES: Record<string, string> = {
  usa: "United States", "u s a": "United States", "united states of america": "United States",
  uk: "United Kingdom", "u k": "United Kingdom", "great britain": "United Kingdom",
  uae: "United Arab Emirates", "south korea": "South Korea", "north korea": "North Korea",
  russia: "Russia", vietnam: "Vietnam", bolivia: "Bolivia", venezuela: "Venezuela", iran: "Iran",
};

function clean(value?: string | null) {
  return (value ?? "").trim().replace(/\s+/g, " ");
}

export function normalizeIndustry(value?: string | null, accountValues: string[] = []): string {
  const input = clean(value);
  if (!input) return "";
  const folded = input.toLocaleLowerCase();
  for (const canonical of [...INDUSTRIES, ...accountValues]) {
    const base = canonical.toLocaleLowerCase();
    if (folded === base || folded === `${base}s` || folded === `${base}es`) return canonical;
  }
  return input.slice(0, 200);
}

export function normalizeCountry(value?: string | null): string {
  const input = clean(value);
  if (!input) return "";
  const folded = input.toLocaleLowerCase();
  if (COUNTRY_ALIASES[folded]) return COUNTRY_ALIASES[folded];
  return FULL_COUNTRIES.find((country) => country.toLocaleLowerCase() === folded) ?? input.slice(0, 200);
}

export function normalizeProspectFields<T extends object>(fields: T): T {
  const source = fields as { industry?: string | null; country?: string | null; website?: string | null };
  return {
    ...fields,
    ...(source.industry != null ? { industry: normalizeIndustry(source.industry) || "Other" } : {}),
    ...(source.country != null ? { country: normalizeCountry(source.country) || null } : {}),
    ...(source.website != null ? { website: normalizeDomain(source.website) } : {}),
  } as T;
}

export function taxonomySuggestions(accountValues: string[], base: readonly string[]) {
  return [...new Map([...base, ...accountValues].map((value) => [value.toLocaleLowerCase(), value])).values()].sort((a, b) => a.localeCompare(b));
}
