import type { Json } from "@/integrations/supabase/types";

export type AuditCsvRow = {
  created_at: string; actor_id: string | null; action: string; target_type: string; target_id: string | null;
  space_id: string | null; metadata: Json;
};

function csvCell(value: unknown): string {
  let text = typeof value === "string" ? value : JSON.stringify(value ?? "");
  // Spreadsheet formula injection is not a valid audit field, even for trusted staff.
  if (/^[=+\-@]/.test(text)) text = `'${text}`;
  return `"${text.replaceAll('"', '""')}"`;
}

export function auditRowsToCsv(rows: AuditCsvRow[]): string {
  const header = ["timestamp", "actor_id", "action", "target_type", "target_id", "space_id", "metadata"];
  return [header.map(csvCell).join(","), ...rows.map(row => [row.created_at, row.actor_id, row.action, row.target_type, row.target_id, row.space_id, row.metadata].map(csvCell).join(","))].join("\r\n") + "\r\n";
}
