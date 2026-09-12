import { Link } from "@tanstack/react-router";
import { Check } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { PLANS } from "@/lib/prospectiq";
import { cn } from "@/lib/utils";

export function PricingCards({ compact = false }: { compact?: boolean }) {
  return (
    <div className="grid gap-5 md:grid-cols-2 lg:grid-cols-4">
      {PLANS.map((plan) => {
        const popular = "popular" in plan && plan.popular;
        return (
          <div
            key={plan.id}
            className={cn(
              "surface relative flex flex-col p-6",
              popular && "border-primary/40 shadow-[0_0_0_1px_var(--color-primary)]",
            )}
          >
            {popular && (
              <Badge className="absolute -top-2.5 left-6">Most Popular</Badge>
            )}
            <h3 className="text-base font-semibold">{plan.name}</h3>
            <div className="mt-3 flex items-baseline gap-1">
              <span className="text-3xl font-bold tracking-tight">{plan.price}</span>
              <span className="text-sm text-muted-foreground">{plan.period}</span>
            </div>
            <ul className="mt-5 flex-1 space-y-2.5">
              {plan.features.map((f) => (
                <li key={f} className="flex gap-2.5 text-sm text-muted-foreground">
                  <Check className="mt-0.5 size-4 shrink-0 text-success" aria-hidden />
                  <span>{f}</span>
                </li>
              ))}
            </ul>
            <Button
              asChild
              className="mt-6"
              variant={popular ? "default" : "outline"}
              size={compact ? "sm" : "default"}
            >
              <Link to="/signup">{plan.cta}</Link>
            </Button>
          </div>
        );
      })}
    </div>
  );
}
