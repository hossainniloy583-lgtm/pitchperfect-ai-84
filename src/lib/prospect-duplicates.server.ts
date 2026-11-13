import { normalizeDomain, normalizeName } from "./lead-quality";
import { applyScope, type Resolved } from "./rover-scope.server";

export type DuplicateInput = { business_name: string; website?: string | undefined; city?: string | undefined };
export async function findDuplicatesInScope(r: Resolved, input: DuplicateInput) {
  const { data, error } = await applyScope(r.read.from("prospects").select("id,business_name,website,city,created_at"), r.scope, r.userId).limit(5000);
  if (error) throw new Error("Could not check for duplicates.");
  const domain = normalizeDomain(input.website);
  const name = normalizeName(input.business_name), city = normalizeName(input.city);
  return (data ?? []).filter((row: { id: string; business_name: string; website: string | null; city: string | null }) => {
    const sameDomain = domain && normalizeDomain(row.website) === domain;
    const sameNameCity = name && normalizeName(row.business_name) === name && normalizeName(row.city) === city;
    return sameDomain || sameNameCity;
  });
}
