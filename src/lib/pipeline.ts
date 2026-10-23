// Pure, client-safe pipeline rules: phase grouping, due labels, going-cold,
// weighted value and the complete-next-step state machine. No I/O here.

export type PipelinePhase = {
  key: string;
  label: string;
  statuses: readonly string[];
  coldDays: number;
  winChance: number;
  defaultNext: string;
  defaultDueDays: number;
  emptyHint: string;
};

export const PIPELINE_PHASES: readonly PipelinePhase[] = [
  { key: "review", label: "To review", statuses: ["New", "Reviewed"], coldDays: 7, winChance: 0.05, defaultNext: "Review and score this prospect", defaultDueDays: 1, emptyHint: "New prospects land here. Review them while they're fresh." },
  { key: "ready", label: "Ready to contact", statuses: ["Ready to Contact"], coldDays: 3, winChance: 0.1, defaultNext: "Send intro email", defaultDueDays: 0, emptyHint: "Prospects you've reviewed and scored show up here." },
  { key: "contacted", label: "Contacted", statuses: ["Contacted"], coldDays: 5, winChance: 0.15, defaultNext: "Follow-up #1", defaultDueDays: 3, emptyHint: "After you send the first message, move them here." },
  { key: "replied", label: "Replied", statuses: ["Replied"], coldDays: 2, winChance: 0.35, defaultNext: "Book a meeting", defaultDueDays: 2, emptyHint: "Replies show up here. Answer fast." },
  { key: "meeting", label: "Meeting", statuses: ["Meeting Booked", "Qualified"], coldDays: 7, winChance: 0.6, defaultNext: "Send proposal", defaultDueDays: 1, emptyHint: "Booked meetings and qualified deals live here." },
] as const;

export const CLOSED_STATUSES = ["Won", "Lost"] as const;

/** Progression is server-owned: a genuine stage change starts a fresh ladder. */
export function stageChangePatch(previous: string, next: string, now = Date.now()) {
  return previous === next ? {} : { stage_changed_at: new Date(now).toISOString(), follow_up_step: 0 };
}

export function phaseForStatus(status: string): PipelinePhase | null {
  return PIPELINE_PHASES.find((p) => p.statuses.includes(status)) ?? null;
}

export function isClosed(status: string) {
  return (CLOSED_STATUSES as readonly string[]).includes(status);
}

const DAY = 86_400_000;

function startOfDay(t: number) {
  const d = new Date(t);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

export function daysInStage(p: { stage_changed_at?: string | null; created_at: string }, now = Date.now()) {
  const from = Date.parse(p.stage_changed_at ?? p.created_at);
  return Math.max(0, Math.floor((now - from) / DAY));
}

/** Days since the latest activity, else stage change, else creation. */
export function idleDays(
  p: { stage_changed_at?: string | null; created_at: string },
  lastActivityAt?: string | null,
  now = Date.now(),
) {
  const from = Date.parse(lastActivityAt ?? p.stage_changed_at ?? p.created_at);
  return Math.max(0, Math.floor((now - from) / DAY));
}

export function isGoingCold(status: string, idle: number) {
  const phase = phaseForStatus(status);
  return phase != null && idle > phase.coldDays;
}

export type DueState = "overdue" | "today" | "upcoming" | "none";

export function dueState(due: string | null | undefined, now = Date.now()): DueState {
  if (!due) return "none";
  const t = Date.parse(due);
  if (Number.isNaN(t)) return "none";
  const today = startOfDay(now);
  const day = startOfDay(t);
  if (day < today) return "overdue";
  if (day === today) return "today";
  return "upcoming";
}

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export function dueLabel(due: string | null | undefined, now = Date.now()): string {
  if (!due) return "No date";
  const t = Date.parse(due);
  if (Number.isNaN(t)) return "No date";
  const today = startOfDay(now);
  const day = startOfDay(t);
  const diff = Math.round((day - today) / DAY);
  if (diff < 0) return `Overdue ${Math.abs(diff)}d`;
  if (diff === 0) return "Today";
  if (diff === 1) return "Tomorrow";
  const d = new Date(day);
  if (diff <= 6) return WEEKDAYS[d.getDay()]!;
  return `${MONTHS[d.getMonth()]} ${d.getDate()}`;
}

/** Overdue first (oldest first), then today/upcoming by date, no date last. */
export function compareByDue<T extends { next_action_due?: string | null }>(a: T, b: T, now = Date.now()) {
  const ra = dueRank(a.next_action_due, now);
  const rb = dueRank(b.next_action_due, now);
  return ra - rb;
}

function dueRank(due: string | null | undefined, now: number) {
  const t = due ? Date.parse(due) : Number.NaN;
  if (Number.isNaN(t)) return Number.MAX_SAFE_INTEGER;
  return startOfDay(t);
}

export function weightedValue(value: number | null | undefined, status: string) {
  const phase = phaseForStatus(status);
  if (value == null || !phase) return 0;
  return Math.round(value * phase.winChance);
}

export function formatMoney(value: number | null | undefined, currency = "USD") {
  if (value == null) return null;
  return new Intl.NumberFormat("en-US", { style: "currency", currency, maximumFractionDigits: 0 }).format(value);
}

function isoPlusDays(now: number, days: number) {
  return new Date(startOfDay(now) + days * DAY).toISOString();
}

export type NextStepResult = {
  kind: "update" | "prompt_lost";
  patch?: { status?: string; next_action: string; next_action_due: string | null; follow_up_step: number };
  activity?: { kind: string; detail: string };
  toast?: string;
};

/**
 * State machine for the card tick: completing the current next step records
 * what the user did and schedules the next reminder. Rover never sends.
 */
export function completeNextStepRules(
  p: { status: string; follow_up_step?: number | null; next_action?: string | null },
  now = Date.now(),
): NextStepResult {
  const step = p.follow_up_step ?? 0;
  const done = p.next_action?.trim() || "Next step";
  const log = (kind: string, detail = `Done: ${done}`) => ({ kind, detail });

  switch (p.status) {
    case "New":
    case "Reviewed":
      return {
        kind: "update",
        patch: { status: "Ready to Contact", next_action: "Send intro email", next_action_due: isoPlusDays(now, 0), follow_up_step: 0 },
        activity: log("done"),
        toast: "Reviewed. Intro email due today",
      };
    case "Ready to Contact":
      return {
        kind: "update",
        patch: { status: "Contacted", next_action: "Follow-up #1", next_action_due: isoPlusDays(now, 3), follow_up_step: 1 },
        activity: log("sent"),
        toast: `Marked sent. Follow-up #1 set for ${dueLabel(isoPlusDays(now, 3), now)}`,
      };
    case "Contacted": {
      if (step <= 1)
        return {
          kind: "update",
          patch: { next_action: "Follow-up #2", next_action_due: isoPlusDays(now, 4), follow_up_step: 2 },
          activity: log("follow_up"),
          toast: `Follow-up #2 set for ${dueLabel(isoPlusDays(now, 4), now)} — try another channel`,
        };
      if (step === 2)
        return {
          kind: "update",
          patch: { next_action: "Final follow-up", next_action_due: isoPlusDays(now, 7), follow_up_step: 3 },
          activity: log("follow_up"),
          toast: `Final follow-up set for ${dueLabel(isoPlusDays(now, 7), now)}`,
        };
      if (step === 3)
        return {
          kind: "update",
          patch: { next_action: "No reply yet: close or nurture?", next_action_due: isoPlusDays(now, 0), follow_up_step: 4 },
          activity: log("follow_up"),
          toast: "Time to decide: close it or nurture it",
        };
      return { kind: "prompt_lost" };
    }
    case "Replied": {
      const booking = p.next_action?.trim().toLowerCase() === "book a meeting";
      if (booking)
        return {
          kind: "update",
          patch: { status: "Meeting Booked", next_action: "Discovery call", next_action_due: isoPlusDays(now, 2), follow_up_step: 0 },
          activity: log("done"),
          toast: `Meeting booked. Discovery call set for ${dueLabel(isoPlusDays(now, 2), now)}`,
        };
      return {
        kind: "update",
        patch: { next_action: "Book a meeting", next_action_due: isoPlusDays(now, 2), follow_up_step: 0 },
        activity: log("done"),
        toast: `Book a meeting by ${dueLabel(isoPlusDays(now, 2), now)}`,
      };
    }
    case "Meeting Booked":
      return {
        kind: "update",
        patch: { status: "Qualified", next_action: "Send proposal", next_action_due: isoPlusDays(now, 1), follow_up_step: 0 },
        activity: log("done"),
        toast: "Qualified. Send the proposal tomorrow",
      };
    case "Qualified":
      return {
        kind: "update",
        patch: { next_action: "Follow up on proposal", next_action_due: isoPlusDays(now, 3), follow_up_step: 0 },
        activity: log("follow_up"),
        toast: `Proposal follow-up set for ${dueLabel(isoPlusDays(now, 3), now)}`,
      };
    default:
      return { kind: "update", patch: { next_action: done, next_action_due: null, follow_up_step: 0 }, activity: log("done") };
  }
}

/** Nurture escape from the mark-lost prompt: keep the deal alive, check in later. */
export function nurtureNext(now = Date.now()): NextStepResult {
  return {
    kind: "update",
    patch: { next_action: "Check in", next_action_due: isoPlusDays(now, 30), follow_up_step: 0 },
    activity: { kind: "note", detail: "Chose to nurture instead of closing" },
    toast: `Nurturing. Check in ${dueLabel(isoPlusDays(now, 30), now)}`,
  };
}

export type PipelineRow = {
  id: string;
  business_name: string;
  status: string;
  opportunity_score: number | null;
  recommended_service: string | null;
  next_action: string | null;
  next_action_due: string | null;
  stage_changed_at: string | null;
  created_at: string;
  follow_up_step?: number | null;
  outcome?: string | null;
  outcome_reason?: string | null;
  deal_value?: number | null;
  last_activity_at?: string | null;
};

export function pipelineSummary(rows: PipelineRow[], now = Date.now()) {
  const open = rows.filter((r) => !isClosed(r.status));
  const waitingReview = open.filter((r) => phaseForStatus(r.status)?.key === "review").length;
  const withValue = open.filter((r) => r.deal_value != null);
  const value = withValue.reduce((n, r) => n + (r.deal_value ?? 0), 0);
  const weighted = open.reduce((n, r) => n + weightedValue(r.deal_value, r.status), 0);
  const overdue = open.filter((r) => dueState(r.next_action_due, now) === "overdue").length;
  const today = open.filter((r) => dueState(r.next_action_due, now) === "today").length;
  const cold = open.filter((r) => isGoingCold(r.status, idleDays(r, r.last_activity_at, now))).length;
  return {
    openCount: open.length,
    waitingReview,
    value,
    weighted,
    noValue: open.length - withValue.length,
    overdue,
    today,
    cold,
  };
}

export function winRate(rows: PipelineRow[]) {
  const won = rows.filter((r) => r.status === "Won").length;
  const lost = rows.filter((r) => r.status === "Lost").length;
  const closed = won + lost;
  return closed ? Math.round((won / closed) * 100) : null;
}
