import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { Gauge, Sparkles, Users } from "lucide-react";
import { AppShell, useMyContext } from "@/components/app-shell";
import { Stat } from "@/components/data-bits";
import { Progress } from "@/components/ui/progress";
import { Button } from "@/components/ui/button";
import { PLANS } from "@/lib/prospectiq";
import { listProspects } from "@/lib/prospects.functions";

export const Route = createFileRoute("/_authenticated/usage")({
  head: () => ({
    meta: [
      { title: "Usage — ProspectIQ AI" },
      { name: "description", content: "Track your monthly analysis usage and plan limits." },
      { name: "robots", content: "noindex" },
      { property: "og:title", content: "Usage — ProspectIQ AI" },
      { property: "og:description", content: "Track your monthly analysis usage and plan limits." },
    ],
  }),
  component: UsagePage,
});

function UsagePage() {
  const { data: me } = useMyContext();
  const { data: prospects } = useQuery({ queryKey: ["prospects"], queryFn: () => listProspects() });

  const used = me?.usage?.analyses_used ?? 0;
  const limit = me?.usage?.analysis_limit ?? 3;
  const plan = me?.subscription?.plan ?? "Free";
  const analyzed = (prospects ?? []).filter((p) => p.opportunity_score != null).length;

  return (
    <AppShell title="Usage" subtitle="Your analyses this billing period">
      <div className="grid gap-4 sm:grid-cols-3">
        <Stat label="Analyses used" value={`${used} / ${limit}`} hint={`${plan} plan`} icon={<Gauge className="size-4" />} />
        <Stat label="Reports generated" value={analyzed} hint="all time" icon={<Sparkles className="size-4" />} />
        <Stat label="Prospects saved" value={prospects?.length ?? 0} hint="all time" icon={<Users className="size-4" />} />
      </div>

      <div className="surface mt-6 p-6">
        <div className="flex items-center justify-between">
          <h2 className="text-base font-semibold">This month</h2>
          <span className="text-sm text-muted-foreground tabular-nums">
            {Math.max(limit - used, 0)} remaining
          </span>
        </div>
        <Progress value={limit ? (used / limit) * 100 : 0} className="mt-4 h-2" />
        <p className="mt-3 text-sm text-muted-foreground">
          One credit is used per successful analysis. Failed or cancelled analyses never cost a
          credit. Regenerating outreach is always free.
        </p>
      </div>

      <div className="mt-6 grid gap-4 md:grid-cols-2 xl:grid-cols-4">
        {PLANS.map((p) => (
          <div
            key={p.id}
            className={`surface p-5 ${p.name === plan ? "ring-2 ring-primary" : ""}`}
          >
            <div className="flex items-baseline justify-between">
              <h3 className="font-semibold">{p.name}</h3>
              <span className="text-sm text-muted-foreground">
                {p.price}
                {p.period}
              </span>
            </div>
            <p className="mt-2 text-sm text-muted-foreground">{p.limit} analyses / month</p>
            {p.name === plan ? (
              <p className="mt-4 text-sm font-medium text-primary">Current plan</p>
            ) : (
              <Button asChild variant="outline" size="sm" className="mt-4 w-full">
                <Link to="/settings">Change plan</Link>
              </Button>
            )}
          </div>
        ))}
      </div>
    </AppShell>
  );
}
