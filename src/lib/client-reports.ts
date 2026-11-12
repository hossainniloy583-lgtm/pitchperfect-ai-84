import { localInstant } from "./routines";
export type ReportSnapshot = { clientName: string; researched: number; contacted: number; replies: number; meetings: number; pipelineValue: number; target: number | null; targetProgress: number | null; highlights: string; meetingList: { company: string; date: string }[] };
export function reportPeriod(kind: "week" | "month", date: string) {
  const end = new Date(`${date.slice(0, 10)}T12:00:00Z`);
  if (kind === "month") end.setUTCDate(1); else end.setUTCDate(end.getUTCDate() - ((end.getUTCDay() + 6) % 7));
  const start = new Date(end); if (kind === "month") start.setUTCMonth(start.getUTCMonth() - 1); else start.setUTCDate(start.getUTCDate() - 7);
  return { start: start.toISOString().slice(0, 10), end: end.toISOString().slice(0, 10) };
}
export function nextReportDue(kind: "week" | "month", date: string, timezone: string) {
  const d = new Date(`${date.slice(0, 10)}T12:00:00Z`);
  if (kind === "month") { d.setUTCDate(1); d.setUTCMonth(d.getUTCMonth() + 1); } else d.setUTCDate(d.getUTCDate() + 7 - ((d.getUTCDay() + 6) % 7));
  return localInstant(d.toISOString().slice(0, 10), "08:00", timezone);
}
export async function hashReportToken(token: string) {
  return Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token))), b => b.toString(16).padStart(2, "0")).join("");
}
export function newReportToken() { return Array.from(crypto.getRandomValues(new Uint8Array(32)), b => b.toString(16).padStart(2, "0")).join(""); }
export function reportHighlightInput(s: ReportSnapshot) { return JSON.stringify({ clientName: s.clientName, researched: s.researched, contacted: s.contacted, replies: s.replies, meetings: s.meetings, pipelineValue: s.pipelineValue, target: s.target }); }