import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, ArrowRight, Check } from "lucide-react";
import { toast } from "sonner";
import { saveOnboarding } from "@/lib/profile.functions";
import { ACCOUNT_TYPES, SERVICES } from "@/lib/prospectiq";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Progress } from "@/components/ui/progress";
import { Wordmark } from "@/components/brand";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_authenticated/onboarding")({
  head: () => ({
    meta: [
      { title: "Welcome — Rover" },
      { name: "description", content: "Set up your Rover workspace in three quick steps." },
      { name: "robots", content: "noindex" },
      { property: "og:title", content: "Welcome to Rover" },
      { property: "og:description", content: "Set up your workspace in three quick steps." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: Onboarding,
});

function Onboarding() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [step, setStep] = useState(1);
  const [accountType, setAccountType] = useState("");
  const [services, setServices] = useState<string[]>([]);
  const [industries, setIndustries] = useState("");
  const [markets, setMarkets] = useState("");
  const [clientSize, setClientSize] = useState("");
  const [saving, setSaving] = useState(false);

  function toggleService(name: string) {
    setServices((prev) =>
      prev.includes(name) ? prev.filter((s) => s !== name) : [...prev, name],
    );
  }

  const [done, setDone] = useState(false);

  async function complete(payload: Parameters<typeof saveOnboarding>[0]["data"]) {
    setSaving(true);
    try {
      await saveOnboarding({ data: payload });
      // Refetch (not just invalidate) so the route gate sees onboarded=true
      // before we leave this page — otherwise it bounces us back here.
      await queryClient.refetchQueries({ queryKey: ["me"] });
      setDone(true);
    } catch {
      toast.error("We couldn't save your setup", { description: "Please try again." });
      setSaving(false);
    }
  }

  function finish() {
    return complete({
      account_type: accountType,
      services,
      target_industries: industries,
      target_markets: markets,
      client_size: clientSize,
    });
  }

  function skip() {
    return complete({ skipped: true });
  }

  if (done) {
    return (
      <div className="relative flex min-h-screen flex-col items-center justify-center bg-background px-5 py-12">
        <div aria-hidden className="grid-bg pointer-events-none absolute inset-0 opacity-60" />
        <div className="relative w-full max-w-md text-center page-enter">
          <div className="mb-8 flex justify-center">
            <Wordmark />
          </div>
          <div className="surface p-9 shadow-[var(--shadow-elevated)]">
            <div className="mx-auto mb-5 flex size-14 items-center justify-center rounded-full bg-primary/10">
              <Check className="size-7 text-primary" aria-hidden />
            </div>
            <h1 className="text-3xl font-bold tracking-tight">Welcome to Rover</h1>
            <p className="mt-2 text-sm text-muted-foreground">
              Your workspace is ready. Let's go find your next client.
            </p>
            <Button className="mt-7 w-full" onClick={() => navigate({ to: "/dashboard" })}>
              Enter your dashboard <ArrowRight className="size-4" />
            </Button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="relative flex min-h-screen flex-col items-center justify-center bg-background px-5 py-12">
      <div aria-hidden className="grid-bg pointer-events-none absolute inset-0 opacity-60" />
      <div className="relative w-full max-w-2xl">
        <div className="mb-8 flex justify-center">
          <Wordmark />
        </div>
        <div className="surface p-7 shadow-[var(--shadow-elevated)] sm:p-9">
          <Progress value={(step / 3) * 100} className="h-1.5" />
          <p className="mt-4 text-xs font-medium text-muted-foreground">Step {step} of 3</p>

          {step === 1 && (
            <div className="mt-2">
              <h1 className="text-2xl font-bold tracking-tight">Welcome to Rover</h1>
              <p className="mt-1.5 text-sm text-muted-foreground">What best describes you?</p>
              <div className="mt-6 grid gap-2.5 sm:grid-cols-2">
                {ACCOUNT_TYPES.map((t) => (
                  <button
                    key={t}
                    type="button"
                    onClick={() => setAccountType(t)}
                    aria-pressed={accountType === t}
                    className={cn(
                      "flex items-center justify-between rounded-xl border px-4 py-3.5 text-left text-sm font-medium transition-colors",
                      accountType === t
                        ? "border-primary bg-accent text-accent-foreground"
                        : "border-border bg-card hover:bg-secondary",
                    )}
                  >
                    {t}
                    {accountType === t && <Check className="size-4" aria-hidden />}
                  </button>
                ))}
              </div>
            </div>
          )}

          {step === 2 && (
            <div className="mt-2">
              <h1 className="text-2xl font-bold tracking-tight">What services do you sell?</h1>
              <p className="mt-1.5 text-sm text-muted-foreground">
                Rover prioritizes recommendations you can actually deliver.
              </p>
              <div className="mt-6 flex flex-wrap gap-2">
                {SERVICES.map((s) => (
                  <button
                    key={s}
                    type="button"
                    onClick={() => toggleService(s)}
                    aria-pressed={services.includes(s)}
                    className={cn(
                      "rounded-full border px-3.5 py-2 text-sm font-medium transition-colors",
                      services.includes(s)
                        ? "border-primary bg-primary text-primary-foreground"
                        : "border-border bg-card hover:bg-secondary",
                    )}
                  >
                    {s}
                  </button>
                ))}
              </div>
            </div>
          )}

          {step === 3 && (
            <div className="mt-2">
              <h1 className="text-2xl font-bold tracking-tight">Who do you usually sell to?</h1>
              <p className="mt-1.5 text-sm text-muted-foreground">Optional, but it sharpens every report.</p>
              <div className="mt-6 space-y-4">
                <div className="space-y-2">
                  <Label htmlFor="industries">Industries</Label>
                  <Input
                    id="industries"
                    className="h-11"
                    placeholder="Hospitality, dental clinics, real estate"
                    value={industries}
                    onChange={(e) => setIndustries(e.target.value)}
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="markets">Countries / Markets</Label>
                  <Input
                    id="markets"
                    className="h-11"
                    placeholder="Bangladesh, UAE, United Kingdom"
                    value={markets}
                    onChange={(e) => setMarkets(e.target.value)}
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="size">Typical client size</Label>
                  <Input
                    id="size"
                    className="h-11"
                    placeholder="Small local businesses"
                    value={clientSize}
                    onChange={(e) => setClientSize(e.target.value)}
                  />
                </div>
              </div>
            </div>
          )}

          <div className="mt-8 flex items-center justify-between gap-3">
            <Button
              variant="ghost"
              onClick={() => setStep((s) => s - 1)}
              disabled={step === 1}
              className={cn(step === 1 && "invisible")}
            >
              <ArrowLeft className="size-4" /> Back
            </Button>
            <div className="flex items-center gap-2">
              <Button variant="ghost" onClick={skip} disabled={saving} className="text-muted-foreground">
                Skip for now
              </Button>
              {step < 3 ? (
                <Button
                  onClick={() => setStep((s) => s + 1)}
                  disabled={(step === 1 && !accountType) || (step === 2 && services.length === 0)}
                >
                  Continue <ArrowRight className="size-4" />
                </Button>
              ) : (
                <Button onClick={finish} disabled={saving}>
                  {saving ? "Saving…" : "Go to Dashboard"} <ArrowRight className="size-4" />
                </Button>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
