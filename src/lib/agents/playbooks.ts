// Client-safe playbook rules (Phase C). Server validates again at save and run.
import { normalizeTier } from "../plans";
import { AGENT_POLICY } from "./policy";
import { SPECIALISTS, type AgentId } from "./registry";
import { CLONABLE_BASES, isCustomAgentId, type CustomAgentLike } from "./custom";

export const PLAYBOOK_LIMITS = { Free: 0, Starter: 3, Pro: 20, Agency: 60 } as const;
export function playbookLimit(plan: string) { return PLAYBOOK_LIMITS[normalizeTier(plan)]; }
export function canActivatePlaybook(plan: string, otherActive: number) { return otherActive < playbookLimit(plan); }

export const MAX_STEPS = 8;
export const NAME_MAX = 60;
export const DESCRIPTION_MAX = 300;
export const STEP_INSTRUCTION_MAX = 500;

export type PlaybookStep = { agent_id: string; instruction: string };
export type PlaybookInput = { name: string; description?: string; steps: PlaybookStep[]; applies_to?: { stages?: string[]; industries?: string[]; services?: string[] } };

/** Artifact kinds a step implies, inferred from its instruction text. */
export function impliedKinds(instruction: string): string[] {
  const t = instruction.toLowerCase();
  const kinds = new Set<string>();
  if (/outreach|cold email|email draft|linkedin message|breakup email/.test(t)) kinds.add("outreach");
  if (/follow[- ]?up/.test(t)) kinds.add("follow_up");
  if (/proposal/.test(t)) kinds.add("proposal");
  if (/account brief|call prep|discovery call|meeting prep|agenda/.test(t)) kinds.add("account_brief");
  if (/handoff/.test(t)) kinds.add("handoff");
  if (/contact|decision[- ]?maker/.test(t)) kinds.add("contact");
  if (/research|analy[sz]e|evidence|signal/.test(t)) kinds.add("research");
  if (/opportunit|qualif|fit/.test(t)) kinds.add("opportunity");
  return [...kinds];
}

/** Agents usable in playbook steps: built-in specialists plus the user's custom agents. */
export type StepAgent = { id: string; artifacts: string[]; enabled: boolean };
export function stepAgents(customs: CustomAgentLike[]): StepAgent[] {
  const builtIns: StepAgent[] = SPECIALISTS.map((id) => ({ id, artifacts: AGENT_POLICY[id].artifacts, enabled: true }));
  return [
    ...builtIns,
    ...customs.map((c) => ({ id: isCustomAgentId(c.slug) ? c.slug : `custom:${c.slug}`, artifacts: AGENT_POLICY[c.base_agent].artifacts, enabled: c.enabled })),
  ];
}

/** Validate a playbook. Returns a list of human-readable problems (empty = valid). */
export function validatePlaybook(input: PlaybookInput, agents: StepAgent[]): string[] {
  const errors: string[] = [];
  const name = input.name.trim();
  if (!name) errors.push("Name is required.");
  if (name.length > NAME_MAX) errors.push(`Name must be ${NAME_MAX} characters or fewer.`);
  if ((input.description ?? "").length > DESCRIPTION_MAX) errors.push(`Description must be ${DESCRIPTION_MAX} characters or fewer.`);
  if (!input.steps.length) errors.push("Add at least one step.");
  if (input.steps.length > MAX_STEPS) errors.push(`A playbook can have at most ${MAX_STEPS} steps.`);
  const byId = new Map(agents.map((a) => [a.id, a]));
  input.steps.forEach((s, i) => {
    const label = `Step ${i + 1}`;
    const agent = byId.get(s.agent_id);
    if (!agent) { errors.push(`${label}: unknown agent.`); return; }
    if (!agent.enabled) errors.push(`${label}: ${s.agent_id} is disabled.`);
    const instruction = s.instruction.trim();
    if (!instruction) errors.push(`${label}: instruction is required.`);
    if (instruction.length > STEP_INSTRUCTION_MAX) errors.push(`${label}: instruction must be ${STEP_INSTRUCTION_MAX} characters or fewer.`);
    for (const kind of impliedKinds(instruction)) {
      if (!agent.artifacts.includes(kind)) errors.push(`${label}: this agent cannot produce ${kind.replaceAll("_", " ")} output.`);
    }
  });
  return errors;
}

/** Pre-fill playbook steps from a completed mission's approved plan. */
export function stepsFromPlan(plan: { steps?: { agent: string; instruction: string }[] } | null | undefined): PlaybookStep[] {
  return (plan?.steps ?? [])
    .filter((s) => s.agent !== "verifier" && s.agent !== "lead")
    .slice(0, MAX_STEPS)
    .map((s) => ({ agent_id: s.agent, instruction: s.instruction.slice(0, STEP_INSTRUCTION_MAX) }));
}

export const PLAYBOOK_TEMPLATES: { name: string; description: string; steps: PlaybookStep[] }[] = [
  {
    name: "Restaurant social-media pitch",
    description: "Research a restaurant's online presence and pitch social-media management.",
    steps: [
      { agent_id: "scout", instruction: "Find the owner or marketing decision-maker and verify available contact information with sources." },
      { agent_id: "researcher", instruction: "Research the restaurant's current social media and website presence. Separate observed, inferred and unknown findings with evidence links." },
      { agent_id: "strategist", instruction: "Assess fit for social-media services and recommend an offer from my confirmed services." },
      { agent_id: "writer", instruction: "Draft a personalized social-media pitch email tied to the evidence. Never send it." },
    ],
  },
  {
    name: "Branding proposal",
    description: "Assess branding opportunity and draft a proposal from confirmed services only.",
    steps: [
      { agent_id: "researcher", instruction: "Research the company's current brand presence and recent changes, citing sources." },
      { agent_id: "strategist", instruction: "Assess fit for branding work against my confirmed services and recommend an offer." },
      { agent_id: "manager", instruction: "Draft a proposal using only my confirmed services and prices." },
    ],
  },
  {
    name: "Breakup email after 3 follow-ups",
    description: "A final, polite close-the-loop message after repeated follow-ups.",
    steps: [
      { agent_id: "manager", instruction: "Review previous activity and confirm at least three follow-ups were sent without a reply." },
      { agent_id: "writer", instruction: "Draft a short, polite breakup follow-up email that closes the loop and leaves the door open. Never send it." },
    ],
  },
  {
    name: "Discovery call prep",
    description: "Account brief, open questions and an agenda for a discovery call.",
    steps: [
      { agent_id: "researcher", instruction: "Research the company and summarize evidence-backed talking points." },
      { agent_id: "manager", instruction: "Prepare an account brief, open questions and a discovery-call agenda." },
    ],
  },
  {
    name: "Re-engage a cold lead",
    description: "Find a fresh angle and draft a re-engagement message for a cold prospect.",
    steps: [
      { agent_id: "researcher", instruction: "Look for new signals or changes at the company since last contact, with sources." },
      { agent_id: "strategist", instruction: "Decide whether re-engaging is worthwhile and identify the strongest angle." },
      { agent_id: "writer", instruction: "Draft a short re-engagement outreach message tied to the new evidence. Never send it." },
    ],
  },
];
// Fix template 1: add strategist step properly (kept simple above to avoid empty steps).
PLAYBOOK_TEMPLATES[0]!.steps.push({ agent_id: "strategist", instruction: "Assess fit for social-media services and recommend an offer from my confirmed services." });
PLAYBOOK_TEMPLATES[0]!.steps.push({ agent_id: "writer", instruction: "Draft a personalized social-media pitch email tied to the evidence. Never send it." });

export { CLONABLE_BASES };
export type { CustomAgentLike };
