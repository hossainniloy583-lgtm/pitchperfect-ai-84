export type ActionProspect = { opportunity_score: number | null; status: string };
export type ActionActivity = { kind: string; due_at?: string | null; created_at: string };

export function nextAction(prospect: ActionProspect, activities: ActionActivity[] = []) {
  if (prospect.status === "Won" || prospect.status === "Lost") return "No action needed";
  const latest = [...activities].sort((a, b) => b.created_at.localeCompare(a.created_at));
  const followUp = latest.find((a) => a.kind === "follow_up" && a.due_at);
  const lastSent = latest.find((a) => a.kind === "sent");
  if (prospect.status === "Replied") return "Review reply and respond";
  if (prospect.status === "Meeting Booked") return "Prepare for meeting";
  if (followUp && (!lastSent || followUp.created_at >= lastSent.created_at)) {
    return new Date(followUp.due_at ?? "").getTime() <= Date.now() ? "Follow up now" : "Follow up scheduled";
  }
  if (prospect.status === "Contacted" || lastSent) return "Schedule a follow-up";
  if (prospect.opportunity_score == null) return "Analyze prospect";
  return "Review and send outreach";
}
