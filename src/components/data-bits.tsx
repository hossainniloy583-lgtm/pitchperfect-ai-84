import type { ReactNode } from "react";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";

export function ScoreBadge({ score }: { score: number | null | undefined }) {
  if (score == null) {
    return <span className="text-sm text-muted-foreground">—</span>;
  }
  const tone =
    score >= 80
      ? "bg-success/12 text-success border-success/25"
      : score >= 60
        ? "bg-warning/15 text-warning border-warning/30"
        : "bg-muted text-muted-foreground border-border";
  return (
    <span
      className={cn(
        "inline-flex min-w-11 items-center justify-center rounded-md border px-2 py-0.5 text-sm font-semibold tabular-nums",
        tone,
      )}
    >
      {score}
    </span>
  );
}

const statusTone: Record<string, string> = {
  New: "bg-secondary text-secondary-foreground",
  Reviewed: "bg-secondary text-secondary-foreground",
  "Ready to Contact": "bg-accent text-accent-foreground",
  Contacted: "bg-accent text-accent-foreground",
  Replied: "bg-warning/15 text-warning",
  "Meeting Booked": "bg-warning/15 text-warning",
  Qualified: "bg-success/12 text-success",
  Won: "bg-success/12 text-success",
  Lost: "bg-destructive/10 text-destructive",
};

export function StatusBadge({ status }: { status: string }) {
  return (
    <span
      className={cn(
        "inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium whitespace-nowrap",
        statusTone[status] ?? "bg-secondary text-secondary-foreground",
      )}
    >
      {status}
    </span>
  );
}

export function PriorityBadge({ priority }: { priority: string | null | undefined }) {
  if (!priority) return null;
  const tone =
    priority === "High"
      ? "bg-success text-success-foreground"
      : priority === "Medium"
        ? "bg-warning text-warning-foreground"
        : "bg-secondary text-secondary-foreground";
  return <Badge className={tone}>{priority} Opportunity</Badge>;
}

export function EmptyState({
  icon,
  title,
  body,
  action,
}: {
  icon: ReactNode;
  title: string;
  body: string;
  action?: ReactNode;
}) {
  return (
    <div className="surface flex flex-col items-center gap-3 px-6 py-16 text-center">
      <span className="flex size-12 items-center justify-center rounded-xl bg-accent text-accent-foreground">
        {icon}
      </span>
      <h3 className="text-base font-semibold">{title}</h3>
      <p className="max-w-sm text-sm text-muted-foreground">{body}</p>
      {action ? <div className="mt-2">{action}</div> : null}
    </div>
  );
}

export function Stat({
  label,
  value,
  hint,
  icon,
}: {
  label: string;
  value: ReactNode;
  hint?: string;
  icon: ReactNode;
}) {
  return (
    <div className="surface p-5 transition-shadow duration-200 hover:shadow-[var(--shadow-elevated)]">
      <div className="flex items-start justify-between">
        <span className="text-sm text-muted-foreground">{label}</span>
        <span className="flex size-8 items-center justify-center rounded-lg bg-accent text-accent-foreground">
          {icon}
        </span>
      </div>
      <p className="mt-3 text-3xl font-bold tracking-tight tabular-nums">{value}</p>
      {hint ? <p className="mt-1 text-xs text-muted-foreground">{hint}</p> : null}
    </div>
  );
}
