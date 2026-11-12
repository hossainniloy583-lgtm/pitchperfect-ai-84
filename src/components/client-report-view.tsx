import { Download } from "lucide-react";
import { toast } from "sonner";
import { Button } from "./ui/button";
import type { ReportSnapshot } from "@/lib/client-reports";
import type { ReportBranding } from "@/lib/agency-clients";
import { downloadClientReport } from "@/lib/report-pdf";
export function ClientReportView({ report, branding }: { report: { snapshot: ReportSnapshot; period_start: string; period_end: string }; branding: ReportBranding }) {
  const s = report.snapshot;
  return <section className="min-w-0 space-y-4 border-y border-border py-5">
    <div className="flex flex-wrap items-center justify-between gap-3"><div className="flex items-center gap-3">{branding.logoUrl && <img src={branding.logoUrl} alt="Report logo" className="size-12 object-contain" />}<div><h3 className="break-words text-lg font-semibold">{s.clientName}</h3><p className="text-xs text-muted-foreground">{report.period_start} – {report.period_end}</p></div></div><Button variant="outline" onClick={() => downloadClientReport(report, branding).catch(() => toast.error("The report PDF could not be downloaded."))}><Download className="size-4" />Download PDF</Button></div>
    <dl className="grid grid-cols-2 gap-4 sm:grid-cols-5">{[["Researched", s.researched], ["Contacted", s.contacted], ["Replies", s.replies], ["Meetings", s.meetings], ["Pipeline value", s.pipelineValue]].map(([k, v]) => <div key={k}><dt className="text-xs text-muted-foreground">{k}</dt><dd className="mt-1 text-xl font-semibold tabular-nums">{Number(v).toLocaleString()}</dd></div>)}</dl>
    <p className="text-sm text-muted-foreground">Meeting target: {s.meetings} / {s.target ?? "Not set"} · {s.targetProgress ?? 0}%</p>
    {s.highlights && <p className="whitespace-pre-wrap break-words text-sm">{s.highlights}</p>}
    {s.meetingList.length > 0 && <div><h4 className="mb-2 text-sm font-medium">Shared meetings</h4>{s.meetingList.map((m, i) => <p key={i} className="break-words text-sm text-muted-foreground">{m.company} · {m.date}</p>)}</div>}
  </section>;
}