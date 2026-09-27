import { useState } from "react";
import { ArrowUpRight, Check, Eye, MessageCircle, Search, SlidersHorizontal, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";

const examples: [
  { query: string; filters: string[]; leads: { initials: string; name: string; role: string; company: string; place: string; fit: string; score: string; signal: string }[] },
  { query: string; filters: string[]; leads: { initials: string; name: string; role: string; company: string; place: string; fit: string; score: string; signal: string }[] },
] = [
  {
    query: "Find founders at independent design agencies in London with 10–50 employees",
    filters: ["Design agencies", "London", "10–50 employees", "Founder"],
    leads: [
      { initials: "AC", name: "Alex Carter", role: "Founder", company: "Northline Studio", place: "London, UK", fit: "Strong match", score: "86", signal: "Industry, location & role match" },
      { initials: "JM", name: "Jordan Morgan", role: "Managing Director", company: "Fieldwork Creative", place: "London, UK", fit: "Good match", score: "74", signal: "Industry & location match" },
      { initials: "ST", name: "Sam Taylor", role: "Co-founder", company: "Atelier & Co.", place: "London, UK", fit: "Good match", score: "71", signal: "Role & location match" },
    ],
  },
  {
    query: "Find marketing directors at healthcare companies in New York with 50–200 employees",
    filters: ["Healthcare", "New York", "50–200 employees", "Marketing Director"],
    leads: [
      { initials: "RP", name: "Riley Parker", role: "Marketing Director", company: "Harbor Health", place: "New York, US", fit: "Strong match", score: "88", signal: "Industry, location & role match" },
      { initials: "CB", name: "Casey Brooks", role: "Head of Marketing", company: "Wellpath Group", place: "New York, US", fit: "Good match", score: "76", signal: "Industry & location match" },
      { initials: "DL", name: "Drew Lee", role: "Growth Lead", company: "Northwell Labs", place: "New York, US", fit: "Good match", score: "70", signal: "Industry & location match" },
    ],
  },
];

export function LandingDemo() {
  const [active, setActive] = useState(0);
  const [draft, setDraft] = useState(examples[0].query);
  const [showing, setShowing] = useState(true);
  const example = examples[active] ?? examples[0];

  function runDemo() {
    setShowing(false);
    const next = active === 0 ? 1 : 0;
    setTimeout(() => {
      setActive(next);
      setDraft((examples[next] ?? examples[0]).query);
      setShowing(true);
    }, 350);
  }

  return (
    <div className="mx-auto max-w-5xl" aria-label="Illustrative lead finder preview">
      <div className="mx-auto max-w-3xl border border-border bg-card p-2 shadow-[var(--shadow-elevated)] sm:p-3">
        <div className="flex items-center gap-3 bg-secondary px-3 py-2 sm:px-5">
          <Search className="size-5 shrink-0 text-primary" aria-hidden />
          <div className="min-w-0 flex-1 py-2 text-left text-sm font-medium text-foreground sm:text-base">{draft}</div>
          <Button type="button" onClick={runDemo} size="icon" aria-label="Try another sample search" title="Try another sample search" className="size-10 shrink-0">
            <ArrowUpRight className="size-4" />
          </Button>
        </div>
      </div>

      <div className="mx-auto mt-5 flex flex-wrap items-center justify-center gap-x-5 gap-y-2 text-xs font-medium text-muted-foreground">
        <span className="flex items-center gap-1.5"><MessageCircle className="size-3.5 text-primary" /> Describe who you need</span>
        <span className="flex items-center gap-1.5"><SlidersHorizontal className="size-3.5 text-primary" /> Refine in conversation</span>
        <span className="flex items-center gap-1.5"><Eye className="size-3.5 text-primary" /> Reveal when ready</span>
      </div>

      <div className="mt-8 overflow-hidden border border-border bg-card text-left shadow-[var(--shadow-elevated)] sm:mt-10">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-5 py-4 sm:px-7">
          <div className="flex items-center gap-3">
            <span className="flex size-8 items-center justify-center bg-accent text-primary"><Sparkles className="size-4" /></span>
            <span className="font-semibold">Lead finder</span>
            <span className="hidden text-xs text-muted-foreground sm:inline">/ Conversation preview</span>
          </div>
          <span className="text-xs text-muted-foreground">Illustrative example · Not live results</span>
        </div>
        <div className="grid lg:grid-cols-[260px_minmax(0,1fr)]">
          <div className="border-b border-border bg-secondary/50 px-5 py-6 lg:border-r lg:border-b-0 lg:px-6">
            <div className="mb-5 flex items-center gap-2 text-xs font-semibold uppercase text-primary"><SlidersHorizontal className="size-3.5" /> Search criteria</div>
            <p className="text-sm leading-relaxed text-foreground">“{example.query}”</p>
            <div className="mt-6 flex flex-wrap gap-2">
              {example.filters.map((filter) => <span key={filter} className="border border-border bg-card px-2.5 py-1.5 text-xs font-medium">{filter}</span>)}
            </div>
            <div className="mt-8 border-t border-border pt-5 text-xs leading-relaxed text-muted-foreground">Keep chatting to narrow the list by role, location, industry or company size.</div>
          </div>
          <div className="min-w-0">
            <div className="flex items-center justify-between border-b border-border px-5 py-4 sm:px-7">
              <div><p className="text-sm font-semibold">Matching people</p><p className="mt-0.5 text-xs text-muted-foreground">Illustrative match confidence and criteria-fit scores</p></div>
              <span className="text-xs font-medium text-primary">03 sample results</span>
            </div>
            <div className={showing ? "animate-demo-enter" : "opacity-40"}>
              {example.leads.map((lead) => (
                <div key={lead.name} className="grid gap-3 border-b border-border px-5 py-4 last:border-b-0 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center sm:px-7">
                  <div className="flex min-w-0 items-center gap-3">
                    <span className="flex size-10 shrink-0 items-center justify-center bg-accent text-xs font-bold text-primary">{lead.initials}</span>
                    <div className="min-w-0"><p className="truncate text-sm font-semibold">{lead.name}</p><p className="truncate text-xs text-muted-foreground">{lead.role} · {lead.company}</p></div>
                  </div>
                  <div className="flex items-center gap-3 pl-13 sm:pl-0">
                    <span className="hidden text-xs text-muted-foreground md:block">{lead.place}</span>
                    <span className="inline-flex items-center gap-1.5 border border-success/25 bg-success/5 px-2 py-1 text-xs font-medium text-success" title="Illustrative match confidence"><Check className="size-3" /> {lead.fit}</span>
                    <span className="inline-flex min-w-10 justify-center bg-accent px-2 py-1 text-xs font-bold text-primary" title={`Illustrative quality score: ${lead.signal}`}>{lead.score}</span>
                  </div>
                </div>
              ))}
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border bg-secondary/40 px-5 py-3 text-xs text-muted-foreground sm:px-7"><span>Example quality scores indicate criteria fit, not buying intent.</span><span>Contact details revealed on request</span></div>
          </div>
        </div>
      </div>
    </div>
  );
}