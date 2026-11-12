export type ServiceRiskInput = {
  meetings: number;
  meetingTarget: number | null;
  expectedMeetings: number;
  overdueReplies: number;
  replyWithinHours: number;
  reportCadence: "week" | "month";
  reportDue: boolean;
};

export function expectedMeetings(target: number | null, day: number, daysInMonth: number): number {
  if (!target || target <= 0 || day < 1 || daysInMonth < day) return 0;
  return Math.floor(target * day / daysInMonth);
}

export function serviceRiskReasons(input: ServiceRiskInput): string[] {
  const reasons: string[] = [];
  if ((input.meetingTarget ?? 0) > 0 && input.meetings < input.expectedMeetings) reasons.push(`${input.meetings}/${input.meetingTarget} meetings this month; ${input.expectedMeetings} expected by now`);
  if (input.overdueReplies > 0) reasons.push(`${input.overdueReplies} ${input.overdueReplies === 1 ? "reply" : "replies"} overdue (${input.replyWithinHours} h target)`);
  if (input.reportDue) reasons.push(`${input.reportCadence === "week" ? "Weekly" : "Monthly"} report overdue`);
  return reasons;
}
