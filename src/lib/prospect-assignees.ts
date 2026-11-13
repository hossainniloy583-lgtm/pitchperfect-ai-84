/** Deterministic round-robin: database id order, then the chosen staff order. */
export function roundRobinAssignments(prospectIds: string[], staffIds: string[]): Record<string, string | null> {
  const staff = [...new Set(staffIds)];
  return Object.fromEntries([...new Set(prospectIds)].sort().map((id, index) => [id, staff.length ? staff[index % staff.length]! : null]));
}
