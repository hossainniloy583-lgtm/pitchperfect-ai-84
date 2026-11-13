import type { ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import { Lock, Sparkles } from "lucide-react";
import { useMyContext } from "@/components/app-shell";
import { Button } from "@/components/ui/button";
import { FEATURES, FEATURE_LABELS, hasFeature, type Feature } from "@/lib/plans";
import { cn } from "@/lib/utils";

export function usePlan() {
  const { data, isLoading } = useMyContext();
  const plan = (data as { plan?: string } | undefined)?.plan ?? "Free";
  return {
    plan,
    isAdmin: Boolean((data as { isAdmin?: boolean } | undefined)?.isAdmin),
    loading: isLoading,
    can: (f: Feature) => hasFeature(plan, f),
  };
}

export function UpgradeButton({ feature, size = "sm" }: { feature: Feature; size?: "sm" | "default" }) {
  return (
    <Button asChild size={size}>
      <Link to="/pricing">
        <Sparkles className="size-3.5" /> Upgrade to {FEATURES[feature]}
      </Link>
    </Button>
  );
}

/** Shows children when unlocked; otherwise a blurred, non-interactive teaser with an upgrade prompt. */
export function Locked({
  feature,
  children,
  className,
  teaser,
  unlocked = false,
}: {
  feature: Feature;
  children: ReactNode;
  className?: string;
  teaser?: ReactNode;
  unlocked?: boolean;
}) {
  const { can, loading } = usePlan();
  if (loading || unlocked || can(feature)) return <>{children}</>;
  return (
    <div className={cn("relative overflow-hidden rounded-xl print:hidden", className)}>
      <div aria-hidden className="pointer-events-none select-none blur-[6px] opacity-60" inert>
        {teaser ?? children}
      </div>
      <div className="absolute inset-0 flex items-center justify-center bg-background/40 p-4">
        <div className="surface flex max-w-sm flex-col items-center gap-2 p-5 text-center shadow-lg">
          <span className="flex size-9 items-center justify-center rounded-full bg-accent text-accent-foreground">
            <Lock className="size-4" aria-hidden />
          </span>
          <p className="text-sm font-semibold">{FEATURE_LABELS[feature]}</p>
          <p className="text-xs text-muted-foreground">Available on the {FEATURES[feature]} plan and above.</p>
          <div className="mt-1">
            <UpgradeButton feature={feature} />
          </div>
        </div>
      </div>
    </div>
  );
}

/** Full-page lock for gated pages. */
export function LockedPage({ feature, description }: { feature: Feature; description: string }) {
  return (
    <div className="surface mx-auto flex max-w-lg flex-col items-center gap-3 px-6 py-14 text-center">
      <span className="flex size-12 items-center justify-center rounded-xl bg-accent text-accent-foreground">
        <Lock className="size-5" aria-hidden />
      </span>
      <h2 className="text-lg font-semibold">{FEATURE_LABELS[feature]}</h2>
      <p className="text-sm text-muted-foreground">{description}</p>
      <p className="text-xs text-muted-foreground">Included with {FEATURES[feature]} and above.</p>
      <div className="mt-2">
        <UpgradeButton feature={feature} size="default" />
      </div>
    </div>
  );
}
