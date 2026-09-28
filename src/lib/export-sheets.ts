// Browser-only spreadsheet exports for prospects (CSV opens in Google Sheets; XLSX for Excel).
type Row = Record<string, string | number | null | undefined>;

export type ProspectExportRow = {
  business_name: string;
  industry: string;
  city: string | null;
  country: string | null;
  website: string | null;
  status: string;
  opportunity_score: number | null;
  priority: string | null;
  top_opportunity: string | null;
  recommended_service: string | null;
  starred?: boolean;
  created_at: string;
};

const COLUMNS: { key: keyof ProspectExportRow; label: string }[] = [
  { key: "business_name", label: "Business" },
  { key: "industry", label: "Industry" },
  { key: "city", label: "City" },
  { key: "country", label: "Country" },
  { key: "website", label: "Website" },
  { key: "status", label: "Status" },
  { key: "opportunity_score", label: "Opportunity score" },
  { key: "priority", label: "Priority" },
  { key: "top_opportunity", label: "Top opportunity" },
  { key: "recommended_service", label: "Recommended service" },
  { key: "created_at", label: "Added" },
];

function toRows(list: ProspectExportRow[]): Row[] {
  return list.map((p) => {
    const row: Row = {};
    for (const c of COLUMNS) {
      const v = p[c.key];
      row[c.label] = c.key === "created_at" ? String(v).slice(0, 10) : (v as Row[string]) ?? "";
    }
    return row;
  });
}

function download(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function stamp() {
  return new Date().toISOString().slice(0, 10);
}

export function exportCsv(list: ProspectExportRow[]) {
  const rows = toRows(list);
  const header = COLUMNS.map((c) => c.label);
  const esc = (v: unknown) => {
    let s = String(v ?? "");
    if (/^[=+\-@]/.test(s)) s = `'${s}`; // guard against formula injection
    return `"${s.replace(/"/g, '""')}"`;
  };
  const csv = [header.map(esc).join(","), ...rows.map((r) => header.map((h) => esc(r[h])).join(","))].join("\n");
  download(new Blob(["\ufeff" + csv], { type: "text/csv;charset=utf-8" }), `rover-prospects-${stamp()}.csv`);
}

export async function exportXlsx(list: ProspectExportRow[]) {
  const { default: writeXlsxFile } = await import("write-excel-file/browser");
  const header = COLUMNS.map((c) => ({ value: c.label, fontWeight: "bold" as const }));
  const body = toRows(list).map((r) =>
    COLUMNS.map((c) => {
      const v = r[c.label];
      return typeof v === "number" ? { type: Number, value: v } : { type: String, value: String(v ?? "") };
    }),
  );
  const blob = await writeXlsxFile([header, ...body] as never, { sheet: "Prospects" } as never).toBlob();
  download(blob, `rover-prospects-${stamp()}.xlsx`);
}
