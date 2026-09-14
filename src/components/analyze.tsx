import { useEffect, useState } from "react";
import { Loader2 } from "lucide-react";

const STEPS = [
  "Checking the website",
  "Reviewing digital presence",
  "Scoring the opportunity",
  "Matching your services",
  "Writing outreach",
];

export function AnalyzingOverlay({ businessName }: { businessName: string }) {
  const [step, setStep] = useState(0);
  useEffect(() => {
    const t = setInterval(() => setStep((s) => Math.min(s + 1, STEPS.length - 1)), 3500);
    return () => clearInterval(t);
  }, []);

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed inset-0 z-50 flex items-center justify-center bg-background/85 px-5 backdrop-blur-sm"
    >
      <div className="surface w-full max-w-sm p-7 text-center shadow-[var(--shadow-elevated)]">
        <Loader2 className="mx-auto size-7 animate-spin text-primary" aria-hidden />
        <h2 className="mt-4 text-base font-semibold">Analyzing {businessName}</h2>
        <p className="mt-1 text-sm text-muted-foreground">This usually takes under a minute.</p>
        <ul className="mt-5 space-y-2 text-left">
          {STEPS.map((s, i) => (
            <li
              key={s}
              className={`flex items-center gap-2.5 text-sm transition-opacity ${
                i <= step ? "text-foreground" : "text-muted-foreground opacity-60"
              }`}
            >
              <span
                className={`size-1.5 rounded-full ${i <= step ? "bg-primary" : "bg-border"}`}
                aria-hidden
              />
              {s}
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

export function describeAnalysisError(message: string) {
  if (message.includes("NO_CREDITS"))
    return {
      title: "You're out of analyses",
      description: "Upgrade your plan to keep analyzing prospects this month.",
    };
  if (message.includes("RATE_LIMIT"))
    return { title: "Too many requests", description: "Please wait a moment and try again." };
  if (message.includes("AI_CREDITS"))
    return {
      title: "AI temporarily unavailable",
      description: "Analysis credits need topping up. No credit was used.",
    };
  return {
    title: "We couldn't complete the analysis",
    description: "Nothing was charged. Please try again in a moment.",
  };
}
