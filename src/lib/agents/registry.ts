// Client-safe Rover Team agent registry. Add future agents here as config;
// the orchestrator and UI read everything from this list.
export type AgentId = "lead" | "scout" | "researcher" | "strategist" | "writer" | "manager" | "verifier";

export type AgentDef = {
  id: AgentId;
  name: string;
  short: string; // @mention handle
  role: string;
  /** CSS color token (defined in styles.css) used for ring/name/status only. */
  color: string;
  working: string; // status label while running
  webSearch: boolean;
};

export const AGENTS: Record<AgentId, AgentDef> = {
  lead: { id: "lead", name: "Rover Lead", short: "Lead", role: "Coordinates the team", color: "var(--agent-lead)", working: "Thinking", webSearch: false },
  scout: { id: "scout", name: "Contact Scout", short: "Scout", role: "Finds the right decision-maker", color: "var(--agent-scout)", working: "Searching", webSearch: true },
  researcher: { id: "researcher", name: "Research Analyst", short: "Researcher", role: "Evidence-backed company research", color: "var(--agent-researcher)", working: "Researching", webSearch: true },
  strategist: { id: "strategist", name: "Opportunity Strategist", short: "Strategist", role: "Is this worth pursuing?", color: "var(--agent-strategist)", working: "Working", webSearch: false },
  writer: { id: "writer", name: "Outreach Writer", short: "Writer", role: "Turns evidence into outreach", color: "var(--agent-writer)", working: "Writing", webSearch: false },
  manager: { id: "manager", name: "Account Manager", short: "Manager", role: "Follow-up, meeting prep, proposals & handoff", color: "var(--agent-strategist)", working: "Preparing", webSearch: false },
  verifier: { id: "verifier", name: "Verifier", short: "Verifier", role: "Audits every claim", color: "var(--agent-verifier)", working: "Verifying", webSearch: false },
};

export const SPECIALISTS: AgentId[] = ["scout", "researcher", "strategist", "writer", "manager", "verifier"];

export function agentByMention(handle: string): AgentId | null {
  const h = handle.toLowerCase();
  for (const a of Object.values(AGENTS)) {
    if (a.short.toLowerCase() === h || a.id === h || a.name.toLowerCase().replace(/\s+/g, "") === h) return a.id;
  }
  return null;
}

export const MAX_VERIFY_ROUNDS = 2;

export const MISSION_TEMPLATES = [
  { label: "Find decision-maker", goal: "Find the founder or marketing decision-maker and verify available contact information." },
  { label: "Qualify opportunity", goal: "Analyze whether this company is a strong prospect for my agency." },
  { label: "Build outreach", goal: "Research the company and prepare personalized email + LinkedIn outreach." },
  { label: "Full prospect mission", goal: "Find the contact, research the company, identify the opportunity and write outreach." },
  { label: "Deep research", goal: "Research this company and identify the strongest evidence-backed sales opportunities." },
  { label: "Draft proposal", goal: "Prepare an account brief and a proposal draft using only my confirmed services and prices." },
  { label: "Meeting prep", goal: "Prepare an account brief, open questions and an agenda for a discovery call." },
  { label: "Follow-up mission", goal: "Review previous activity and prepare the best next follow-up." },
];

export const ARTIFACT_LABELS: Record<string, string> = {
  contact: "Contact",
  research: "Research report",
  opportunity: "Opportunity analysis",
  outreach: "Outreach draft",
  follow_up: "Follow-up",
  verification: "Verification",
  proposal: "Proposal draft",
  account_brief: "Account brief",
  handoff: "Delivery handoff",
};

export const MISSION_STATUS_LABEL: Record<string, string> = {
  planning: "Planning",
  awaiting_plan: "Plan ready",
  running: "Working",
  paused: "Paused",
  needs_input: "Needs you",
  waiting_approval: "Waiting for approval",
  partial: "Partially completed",
  completed: "Completed",
  failed: "Failed",
  stopped: "Stopped",
  chat: "Chat",
};

export * from "./identity";
