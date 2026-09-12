import { createFileRoute, Link } from "@tanstack/react-router";
import {
  ArrowRight,
  BarChart3,
  Check,
  MessageSquareQuote,
  ScanSearch,
  Sparkles,
  Target,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { MarketingNav, MarketingFooter } from "@/components/marketing";
import { PricingCards } from "@/components/pricing-cards";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "ProspectIQ AI — Know what to pitch before you reach out" },
      {
        name: "description",
        content:
          "Turn any business into a personalized sales opportunity in seconds. AI prospect audits, opportunity scoring, service recommendations and human outreach.",
      },
      { property: "og:title", content: "ProspectIQ AI — Know what to pitch before you reach out" },
      {
        property: "og:description",
        content:
          "Turn any business into a personalized sales opportunity in seconds. AI prospect audits, opportunity scoring and personalized outreach.",
      },
    ],
  }),
  component: Landing,
});

const steps = [
  {
    n: "01",
    title: "Add a prospect",
    body: "Enter the company's website, social profiles and basic information.",
  },
  {
    n: "02",
    title: "AI finds opportunities",
    body: "ProspectIQ analyzes their digital presence and identifies potential business problems.",
  },
  {
    n: "03",
    title: "Start the conversation",
    body: "Generate personalized outreach based on real opportunities rather than generic cold messages.",
  },
];

const benefits = [
  {
    icon: ScanSearch,
    title: "AI Prospect Audits",
    body: "Understand a business before contacting them.",
  },
  {
    icon: BarChart3,
    title: "Opportunity Scoring",
    body: "Prioritize prospects with stronger sales potential.",
  },
  {
    icon: Target,
    title: "Service Recommendations",
    body: "Know exactly which services you should pitch.",
  },
  {
    icon: MessageSquareQuote,
    title: "Personalized Outreach",
    body: "Generate relevant emails, DMs and WhatsApp messages.",
  },
];

function Landing() {
  return (
    <div className="min-h-screen bg-background">
      <MarketingNav />

      <main>
        <section className="relative overflow-hidden">
          <div aria-hidden className="grid-bg pointer-events-none absolute inset-0 opacity-60" />
          <div className="relative mx-auto max-w-6xl px-5 pt-16 pb-20 sm:pt-24">
            <div className="mx-auto max-w-3xl text-center">
              <Badge variant="secondary" className="mb-5 gap-1.5 rounded-full px-3 py-1">
                <Sparkles className="size-3.5" aria-hidden />
                Evidence-based prospect intelligence
              </Badge>
              <h1 className="text-4xl leading-[1.08] font-bold sm:text-6xl">
                Know what to pitch before you reach out.
              </h1>
              <p className="mx-auto mt-5 max-w-2xl text-base text-muted-foreground sm:text-lg">
                ProspectIQ analyzes a prospect's digital presence, identifies opportunities and
                creates personalized outreach—so you can approach every lead with a reason to talk.
              </p>
              <div className="mt-8 flex flex-col items-center justify-center gap-3 sm:flex-row">
                <Button asChild size="lg">
                  <Link to="/signup">
                    Analyze Your First Prospect
                    <ArrowRight className="size-4" aria-hidden />
                  </Link>
                </Button>
                <Button asChild size="lg" variant="outline">
                  <a href="#how-it-works">See How It Works</a>
                </Button>
              </div>
              <p className="mt-4 text-sm text-muted-foreground">
                3 free prospect analyses. No credit card required.
              </p>
            </div>

            <div className="mx-auto mt-14 max-w-3xl">
              <ReportPreview />
            </div>
          </div>
        </section>

        <section id="how-it-works" className="scroll-mt-20 border-t border-border bg-card">
          <div className="mx-auto max-w-6xl px-5 py-20">
            <h2 className="text-3xl font-bold sm:text-4xl">How it works</h2>
            <p className="mt-3 max-w-xl text-muted-foreground">
              From a company name to a sales-ready conversation in under two minutes.
            </p>
            <div className="mt-10 grid gap-6 md:grid-cols-3">
              {steps.map((s) => (
                <div key={s.n} className="surface p-6">
                  <span className="text-sm font-semibold text-primary">{s.n}</span>
                  <h3 className="mt-3 text-lg font-semibold">{s.title}</h3>
                  <p className="mt-2 text-sm text-muted-foreground">{s.body}</p>
                </div>
              ))}
            </div>
          </div>
        </section>

        <section id="product" className="scroll-mt-20">
          <div className="mx-auto max-w-6xl px-5 py-20">
            <h2 className="text-3xl font-bold sm:text-4xl">Built for people who sell services</h2>
            <p className="mt-3 max-w-xl text-muted-foreground">
              Agencies, freelancers and small sales teams use ProspectIQ to replace guesswork with
              a specific, defensible reason to reach out.
            </p>
            <div className="mt-10 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
              {benefits.map((b) => (
                <div
                  key={b.title}
                  className="surface p-6 transition-shadow duration-200 hover:shadow-[var(--shadow-elevated)]"
                >
                  <span className="inline-flex size-10 items-center justify-center rounded-lg bg-accent text-accent-foreground">
                    <b.icon className="size-5" aria-hidden />
                  </span>
                  <h3 className="mt-4 text-base font-semibold">{b.title}</h3>
                  <p className="mt-1.5 text-sm text-muted-foreground">{b.body}</p>
                </div>
              ))}
            </div>
          </div>
        </section>

        <section id="pricing" className="scroll-mt-20 border-t border-border bg-card">
          <div className="mx-auto max-w-6xl px-5 py-20">
            <h2 className="text-3xl font-bold sm:text-4xl">Simple pricing</h2>
            <p className="mt-3 max-w-xl text-muted-foreground">
              Start free. Upgrade when prospecting becomes a habit.
            </p>
            <div className="mt-10">
              <PricingCards />
            </div>
          </div>
        </section>

        <section>
          <div className="mx-auto max-w-6xl px-5 py-20">
            <div className="surface flex flex-col items-center gap-5 p-10 text-center">
              <h2 className="max-w-xl text-3xl font-bold">
                Turn any business into a personalized sales opportunity in seconds.
              </h2>
              <Button asChild size="lg">
                <Link to="/signup">
                  Start Free
                  <ArrowRight className="size-4" aria-hidden />
                </Link>
              </Button>
            </div>
          </div>
        </section>
      </main>

      <MarketingFooter />
    </div>
  );
}

function ReportPreview() {
  return (
    <div className="surface overflow-hidden shadow-[var(--shadow-elevated)]">
      <div className="flex items-center gap-2 border-b border-border px-5 py-3">
        <span className="size-2.5 rounded-full bg-destructive/60" aria-hidden />
        <span className="size-2.5 rounded-full bg-warning/70" aria-hidden />
        <span className="size-2.5 rounded-full bg-success/60" aria-hidden />
        <span className="ml-3 text-xs text-muted-foreground">Opportunity report</span>
      </div>
      <div className="grid gap-6 p-6 sm:grid-cols-[auto_1fr] sm:p-8">
        <div className="flex flex-col items-center justify-center rounded-xl border border-border bg-secondary px-8 py-6">
          <span className="text-4xl font-bold tracking-tight text-success">84</span>
          <span className="text-xs text-muted-foreground">out of 100</span>
          <Badge className="mt-3 bg-success text-success-foreground">High Opportunity</Badge>
        </div>
        <div className="text-left">
          <h3 className="text-lg font-semibold">Fika Cafe</h3>
          <p className="text-sm text-muted-foreground">Cafe • Dhaka, Bangladesh</p>
          <p className="mt-3 text-sm">
            The business has a strong social presence but lacks a dedicated conversion-focused
            website.
          </p>
          <div className="mt-4">
            <p className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">
              Recommended services
            </p>
            <ul className="mt-2 space-y-1.5">
              {["Website Redesign", "Local SEO", "Conversion Optimization"].map((s) => (
                <li key={s} className="flex items-center gap-2 text-sm">
                  <Check className="size-4 text-success" aria-hidden />
                  {s}
                </li>
              ))}
            </ul>
          </div>
        </div>
      </div>
    </div>
  );
}
