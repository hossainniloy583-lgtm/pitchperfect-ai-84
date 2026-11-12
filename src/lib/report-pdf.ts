import type { ReportSnapshot } from "./client-reports";
import type { ReportBranding } from "./agency-clients";
export async function downloadClientReport(report: { snapshot: ReportSnapshot; period_start: string; period_end: string }, branding: ReportBranding) {
  const { jsPDF } = await import("jspdf");
  const pdf = new jsPDF(); let y = 25;
  pdf.setDrawColor(branding.color); pdf.setLineWidth(2); pdf.line(18, 15, 192, 15);
  if (branding.logoUrl) {
    const image = new Image(); image.crossOrigin = "anonymous"; image.src = branding.logoUrl;
    await image.decode(); const canvas = document.createElement("canvas"); canvas.width = image.naturalWidth; canvas.height = image.naturalHeight;
    const ctx = canvas.getContext("2d"); if (ctx) { ctx.drawImage(image, 0, 0); pdf.addImage(canvas.toDataURL("image/png"), "PNG", 160, 20, 28, 28 * image.naturalHeight / image.naturalWidth); }
  }
  pdf.setFontSize(20); pdf.text(report.snapshot.clientName, 18, y); y += 12;
  pdf.setFontSize(11); pdf.text(`${branding.name} | ${report.period_start} to ${report.period_end}`, 18, y); y += 18;
  const s = report.snapshot;
  for (const line of [`Researched: ${s.researched}`, `Contacted: ${s.contacted}`, `Replies: ${s.replies}`, `Meetings booked: ${s.meetings}`, `Open pipeline value: ${s.pipelineValue}`, `Meeting target: ${s.target ?? "Not set"} | Progress: ${s.targetProgress ?? 0}%`, "", ...pdf.splitTextToSize(s.highlights, 174), ...s.meetingList.map(m => `${m.date} | ${m.company}`)]) {
    if (y > 275) { pdf.addPage(); y = 22; } pdf.text(line, 18, y); y += 7;
  }
  pdf.save(`client-report-${report.period_start}.pdf`);
}