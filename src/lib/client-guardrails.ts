import { ACTIONS, LEVELS, type Action, type Level } from "./agents/guardrails";

export type ClientGuardrailSettings = {
  autonomy: Partial<Record<Action, Level>>;
  dailySendCap: number | null;
  dailyCreditBudget: number | null;
  killSwitch: boolean;
};

export function cleanClientAutonomy(value: unknown): Partial<Record<Action, Level>> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  const result: Partial<Record<Action, Level>> = {};
  for (const [key, level] of Object.entries(value)) {
    if ((ACTIONS as readonly string[]).includes(key) && (LEVELS as readonly string[]).includes(level)) result[key as Action] = level as Level;
  }
  return result;
}

export function changedGuardrailFields(before: ClientGuardrailSettings | null, after: ClientGuardrailSettings): string[] {
  return (["autonomy", "dailySendCap", "dailyCreditBudget", "killSwitch"] as const).filter(key => JSON.stringify(before?.[key] ?? (key === "autonomy" ? {} : key === "killSwitch" ? false : null)) !== JSON.stringify(after[key]));
}
