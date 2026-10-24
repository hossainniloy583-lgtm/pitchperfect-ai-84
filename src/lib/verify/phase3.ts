export type AiMode = "on_open" | "always" | "before_send";
export type AiTrigger = "create" | "open" | "copy" | "send" | "approve";
export function shouldDoubleCheck(mode: AiMode, trigger: AiTrigger) {
  return mode === "always" || trigger === "send" || trigger === "approve" || (mode === "on_open" && (trigger === "open" || trigger === "copy"));
}
export function ownsProofPath(owner: string, path: string) {
  const parts = path.split("/");
  return parts.length === 2 && parts[0] === owner && /^[\w.-]{1,120}$/.test(parts[1] ?? "") && parts[1] !== "." && parts[1] !== "..";
}
export function needsAttention(v: { status: string; criticals: number; source_kind: string }) {
  return v.status === "pending" && (v.criticals > 0 || v.source_kind === "action_approval");
}
export function telegramCanApprove(v: { verdict: string; ai_checked: boolean; source_kind: string; criticals: number } | null) {
  return !!v && (v.ai_checked || v.source_kind === "action_approval") && ["pass", "pass_with_warnings"].includes(v.verdict) && v.criticals === 0;
}
export const SUGGESTION_THRESHOLD = 5;
export const WRITER_THRESHOLD = 3;