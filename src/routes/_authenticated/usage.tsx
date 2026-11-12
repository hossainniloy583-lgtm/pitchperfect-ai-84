import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { Gauge, Sparkles, Users } from "lucide-react";
import { AppShell, useMyContext } from "@/components/app-shell";
import { Stat } from "@/components/data-bits";
import { Progress } from "@/components/ui/progress";
import { Button } from "@/components/ui/button";
import { PLANS } from "@/lib/prospectiq";
import { listProspects } from "@/lib/prospects.functions";
import { getUsageReport } from "@/lib/usage.functions";
import { useAccountScope } from "@/lib/account-scope";
import { getAgencyOverview } from "@/lib/agency-a2.functions";

export const Route = createFileRoute("/_authenticated/usage")({
  head: () => ({
    meta: [
      { title: "Usage — Rover" },
      { name: "description", content: "Track your monthly analysis usage and plan limits." },
      { name: "robots", content: "noindex" },
      { property: "og:title", content: "Usage — Rover" },
      { property: "og:description", content: "Track your monthly analysis usage and plan limits." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: UsagePage,
});

function UsagePage() {
  const { data: me } = useMyContext();
  const { data: prospects } = useQuery({ queryKey: ["prospects"], queryFn: () => listProspects() });
  const { data: report } = useQuery({ queryKey: ["usage-report"], queryFn: () => getUsageReport(), refetchOnWindowFocus: true });
  const q = (k: string) => report?.quotas.find((x) => x.kind === k);
  const analysis = q("analysis");
  const reveal = q("lead_reveal");
  const outreach = q("outreach");
  const used = analysis?.used ?? me?.usage?.analyses_used ?? 0;
  const limit = analysis?.limit ?? me?.usage?.analysis_limit ?? 10;
  const plan = report?.effectivePlan ?? me?.plan ?? "Free";
  const fmt = (x?: { remaining: number | null; limit: number | null }) => (!x ? "—" : x.limit === null ? "Unlimited" : `${x.remaining} / ${x.limit}`);
  const analyzed = (prospects ?? []).filter((p) => p.opportunity_score != null).length;
  const { hasOrgs, account } = useAccountScope();
  const { data: agency } = useQuery({ queryKey: ["agency-overview", account?.orgId], queryFn: () => getAgencyOverview({ data: { orgId: account!.orgId } }), enabled: Boolean(account?.orgId) });
  const agencyData = agency as any; // eslint-disable-line @typescript-eslint/no-explicit-any
  const currentClient = agencyData?.clients?.find((c: any) => c.spaceId === account?.spaceId); // eslint-disable-line @typescript-eslint/no-explicit-any
  const clientAnalysis = currentClient?.credits?.find((c: any) => c.kind === "analysis"); // eslint-disable-line @typescript-eslint/no-explicit-any

  return (
    <AppShell title="Usage" subtitle="Your plan and monthly credit balances">
      {report && report.source !== "subscription" && (
        <div role="note" className="surface mb-4 border-primary/40 p-4 text-sm">
          <p className="font-medium">
            You're using {report.effectivePlan} limits. Your plan on file is {report.contractPlan}.
          </p>
          <p className="mt-1 text-muted-foreground">
            Reason: {report.overrideReason}.{" "}
            {report.overrideExpiresAt ? `Ends ${new Date(report.overrideExpiresAt).toLocaleString()}.` : "No end date — this lasts while the admin role is assigned."}
          </p>
        </div>
      )}
      {hasOrgs && (
        <div role="note" className="surface mb-4 p-4 text-sm">
          <p className="font-medium">{account ? "Agency pool and client allowance" : "Personal credits stay with you"}</p>
          {account && agencyData?.pool ? <p className="mt-1 text-muted-foreground">Agency pool: {agencyData.pool.analyses} of {agencyData.pool.quotas.analysis ?? "∞"} analyses used · This client: {clientAnalysis?.used ?? 0} of {clientAnalysis?.limit ?? "no limit"}. Work here is charged to the agency owner's plan, not your own.</p> : <p className="mt-1 text-muted-foreground">Personal work uses your own plan. Work inside a client or “Our agency” uses that agency owner's pool and any client allowance.</p>}
        </div>
      )}
      {account && agencyData && ["owner", "admin"].includes(agencyData.role) && <details className="surface mb-4 p-4 text-sm"><summary className="cursor-pointer font-medium">Per-client credit breakdown</summary><div className="mt-3 overflow-x-auto"><table className="w-full min-w-[520px] text-left"><thead className="text-xs text-muted-foreground"><tr><th className="py-2">Client</th><th>Analyses</th><th>Reveals</th><th>Outreach</th></tr></thead><tbody>{agencyData.clients.map((c: any) => <tr key={c.spaceId} className="border-t border-border"><td className="py-2 font-medium">{c.name}</td>{(["analysis", "lead_reveal", "outreach"] as const).map(kind => { const u = c.credits.find((x: any) => x.kind === kind); return <td key={kind}>{u?.used ?? 0} / {u?.limit ?? "No limit"}</td>; })}</tr>)}</tbody></table></div></details>}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
        <Stat label="AI analyses remaining" value={`${Math.max(limit - used, 0)} / ${limit}`} hint={`${plan} plan · 1 per successful analysis`} icon={<Gauge className="size-4" />} />
        <Stat label="Lead reveals remaining" value={fmt(reveal)} hint="1 per successful contact reveal" icon={<Users className="size-4" />} />
        <Stat label="Outreach rewrites remaining" value={fmt(outreach)} hint="1 per successful rewrite" icon={<Sparkles className="size-4" />} />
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
           credit. Revealing a contact uses one lead credit only when successful. Outreach rewrites have separate monthly limits on Free and Starter plans.
        </p>
      </div>

      {report && (
        <details className="surface mt-6 p-6 text-sm">
          <summary className="cursor-pointer font-semibold">Usage record for {report.period}</summary>
          <table className="mt-3 w-full text-left">
            <thead className="text-xs text-muted-foreground"><tr><th className="py-1">Credit</th><th>Used</th><th>Charged</th><th>Before record-keeping</th><th>Not charged (failed)</th><th>Refunded</th><th>In progress</th></tr></thead>
            <tbody className="tabular-nums">
              {report.quotas.map((x) => (
                <tr key={x.kind} className="border-t">
                  <td className="py-1">{x.kind === "analysis" ? "Analyses" : x.kind === "lead_reveal" ? "Lead reveals" : "Outreach"}</td>
                  <td>{x.used}</td><td>{x.ledgerSucceeded}</td><td>{x.preLedger}</td><td>{x.failed}</td><td>{x.refunded}</td><td>{x.pending}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="mt-2 text-xs text-muted-foreground">Every charge is recorded once and only after a successful result. Failed attempts are listed but never charged.</p>
        </details>
      )}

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
