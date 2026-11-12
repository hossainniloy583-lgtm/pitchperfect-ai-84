import { SECURITY_SUBPROCESSORS, securityControls, type SecurityReview } from "./security-review";

export async function downloadSecurityReview(review: SecurityReview) {
  const { jsPDF } = await import("jspdf");
  const pdf = new jsPDF({ unit: "mm", format: "a4" });
  let page = 1;
  let y = 24;
  const footer = () => {
    pdf.setFontSize(8);
    pdf.setTextColor(100);
    pdf.text(`Rover security overview · ${review.orgName} · Page ${page}`, 18, 289);
    pdf.setTextColor(0);
  };
  const ensure = (height: number) => {
    if (y + height <= 276) return;
    footer();
    pdf.addPage();
    page += 1;
    y = 22;
  };
  const heading = (text: string) => {
    ensure(16);
    pdf.setFont("helvetica", "bold");
    pdf.setFontSize(14);
    pdf.text(text, 18, y);
    y += 9;
  };
  const paragraph = (text: string, size = 10) => {
    pdf.setFont("helvetica", "normal");
    pdf.setFontSize(size);
    const lines = pdf.splitTextToSize(text, 174) as string[];
    ensure(lines.length * 5 + 3);
    pdf.text(lines, 18, y);
    y += lines.length * 5 + 3;
  };

  pdf.setFillColor(15, 45, 65);
  pdf.rect(0, 0, 210, 12, "F");
  pdf.setFont("helvetica", "bold");
  pdf.setFontSize(22);
  pdf.text("Security overview", 18, y);
  y += 10;
  pdf.setFont("helvetica", "normal");
  pdf.setFontSize(12);
  pdf.text(review.orgName, 18, y);
  y += 7;
  pdf.setFontSize(9);
  pdf.text(`Generated ${new Date(review.generatedAt).toUTCString()} · For client procurement review`, 18, y);
  y += 13;
  paragraph("This overview describes controls implemented in Rover and the settings in force when it was generated. It is not an independent certification or penetration-test report.");

  heading("Controls and current settings");
  for (const [index, control] of securityControls(review).entries()) {
    if (index === 6) {
      footer();
      pdf.addPage();
      page += 1;
      y = 22;
      heading("Controls and current settings (continued)");
    }
    ensure(22);
    pdf.setFont("helvetica", "bold");
    pdf.setFontSize(10);
    pdf.text(`${control.name} — ${control.status}`, 18, y);
    y += 5;
    paragraph(control.detail, 9);
    y += 1;
  }

  heading("Sub-processors and optional integrations");
  for (const processor of SECURITY_SUBPROCESSORS) {
    ensure(14);
    pdf.setFont("helvetica", "bold");
    pdf.setFontSize(9);
    pdf.text(processor.name, 18, y);
    pdf.setFont("helvetica", "normal");
    const lines = pdf.splitTextToSize(processor.purpose, 125) as string[];
    pdf.text(lines, 62, y);
    y += Math.max(6, lines.length * 5 + 2);
  }
  paragraph("Optional integrations process data only when enabled or connected by the workspace. Rover does not claim certifications on behalf of these providers in this document.", 9);
  footer();
  pdf.save(`rover-security-overview-${review.orgName.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "organization"}.pdf`);
}
