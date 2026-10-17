import { createFileRoute } from "@tanstack/react-router";
import { MarketingNav, MarketingFooter } from "@/components/marketing";
import { PricingCards } from "@/components/pricing-cards";

export const Route = createFileRoute("/pricing")({
  head: () => ({
    meta: [
      { title: "Pricing — Rover" },
      {
        name: "description",
        content:
          "Rover pricing: start free with 10 prospect analyses, then scale to 100, 250 or 2,000 AI audits every month.",
      },
      { property: "og:title", content: "Pricing — Rover" },
      {
        property: "og:description",
        content: "Start free with 10 prospect analyses. Plans from $12/month.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: PricingPage,
});

function PricingPage() {
  return (
    <div className="min-h-screen bg-background">
      <MarketingNav />
      <main className="mx-auto max-w-6xl px-5 py-16 sm:py-20">
        <div className="max-w-2xl">
          <h1 className="text-4xl font-bold sm:text-5xl">Pricing</h1>
          <p className="mt-4 text-muted-foreground">
            Every plan includes AI prospect audits, opportunity scoring, service recommendations
            and personalized outreach. Only successful analyses use a credit.
          </p>
        </div>
        <div className="mt-12">
          <PricingCards />
        </div>
      </main>
      <MarketingFooter />
    </div>
  );
}
