import { useEffect, useRef, useState } from "react";
import { Link } from "@tanstack/react-router";
import { ArrowRight, ArrowUpRight, Check, Compass, Eye, Linkedin, Mail, MessageCircle, ScanSearch, Send, Sparkles, Target } from "lucide-react";
import { Button } from "@/components/ui/button";

type Lead = { initials: string; name: string; role: string; company: string; place: string; score: number; observed: string; inferred: string; unknown: string; service: string; hook: string };
type Scenario = { key: string; match: RegExp; query: string; filters: string[]; leads: Lead[] };

const scenarios: Scenario[] = [
  {
    key: "dental", match: /dent|clinic|health|medic/i,
    query: "Dental clinic owners in Manchester",
    filters: ["Dental clinics", "Manchester, UK", "1–50 staff", "Owner / Founder"],
    leads: [
      { initials: "HS", name: "Hannah Shaw", role: "Practice Owner", company: "Brightside Dental", place: "Manchester, UK", score: 84, observed: "No online booking — visitors are asked to call.", inferred: "Out-of-hours visitors may leave without booking.", unknown: "Current patient acquisition cost isn't public.", service: "Website conversion optimization", hook: "visitors need to call to book an appointment" },
      { initials: "OK", name: "Omar Khan", role: "Clinical Director", company: "Northern Smiles", place: "Salford, UK", score: 72, observed: "Last social post was 7 months ago.", inferred: "Social channels may not be supporting new patient trust.", unknown: "Paid ad spend isn't visible.", service: "Social media management", hook: "your social pages have gone quiet recently" },
      { initials: "LP", name: "Lucy Price", role: "Founder", company: "Parkview Dental Care", place: "Stockport, UK", score: 63, observed: "Site loads slowly on mobile.", inferred: "Mobile visitors may bounce before seeing services.", unknown: "Traffic volume isn't public.", service: "Website performance rebuild", hook: "your site takes a while to load on phones" },
    ],
  },
  {
    key: "ecom", match: /shop|ecom|store|retail|brand|cmo|marketing/i,
    query: "Marketing heads at Shopify brands in London",
    filters: ["E-commerce", "London, UK", "10–200 staff", "Head of Marketing"],
    leads: [
      { initials: "EW", name: "Ella Ward", role: "Head of Marketing", company: "Kindred Goods", place: "London, UK", score: 88, observed: "No email capture on the homepage.", inferred: "Repeat-purchase revenue may be underused.", unknown: "Email list size isn't public.", service: "Email & retention marketing", hook: "there's no way to join your list from the homepage" },
      { initials: "TB", name: "Theo Banks", role: "CMO", company: "Loam & Leaf", place: "London, UK", score: 76, observed: "Product pages have no customer reviews.", inferred: "Shoppers may lack social proof to convert.", unknown: "Conversion rate isn't public.", service: "Conversion rate optimization", hook: "your product pages don't show reviews yet" },
      { initials: "MR", name: "Maya Reid", role: "Growth Lead", company: "Saltmarsh Co.", place: "Brighton, UK", score: 66, observed: "Instagram is active but site links are broken.", inferred: "Social traffic may be leaking.", unknown: "Ad budget isn't visible.", service: "Paid social & funnel fixes", hook: "a couple of links from your Instagram bio don't work" },
    ],
  },
  {
    key: "saas", match: /saas|software|tech|cto|startup|app/i,
    query: "Founders of B2B SaaS startups in Berlin",
    filters: ["B2B SaaS", "Berlin, DE", "11–50 staff", "Founder / CEO"],
    leads: [
      { initials: "JF", name: "Jonas Fischer", role: "Co-founder & CEO", company: "Ledgerly", place: "Berlin, DE", score: 82, observed: "Pricing page has no clear call to action.", inferred: "Trial sign-ups may be lower than they could be.", unknown: "Trial-to-paid rate isn't public.", service: "SaaS landing page redesign", hook: "your pricing page doesn't point to a next step" },
      { initials: "AN", name: "Anna Neumann", role: "Founder", company: "Shiftboard", place: "Berlin, DE", score: 74, observed: "Blog hasn't been updated this year.", inferred: "Organic search may be an untapped channel.", unknown: "Search traffic isn't public.", service: "Content & SEO strategy", hook: "the blog has been quiet this year" },
      { initials: "KS", name: "Karim Saleh", role: "CEO", company: "Routewise", place: "Potsdam, DE", score: 61, observed: "No case studies on the website.", inferred: "Buyers may want proof before booking a demo.", unknown: "Sales cycle length isn't public.", service: "Case study production", hook: "there aren't any customer stories on the site yet" },
    ],
  },
];

type Channel = "email" | "linkedin" | "whatsapp";
type Tone = "professional" | "direct" | "casual";

function draft(lead: Lead, channel: Channel, tone: Tone) {
  const first = lead.name.split(" ")[0];
  const hi = tone === "casual" ? `Hey ${first}` : `Hi ${first}`;
  const ask = tone === "direct" ? "Open to a 15-minute call this week?" : tone === "casual" ? "Fancy a quick chat about it?" : "Would it be useful if I shared a couple of ideas?";
  if (channel === "email") return `Subject: A quick thought on ${lead.company}\n\n${hi},\n\nI was looking at ${lead.company} and noticed ${lead.hook}. ${lead.inferred.replace(/\.$/, "")} — which might be worth a look.\n\nWe help teams like yours with ${lead.service.toLowerCase()}. ${ask}\n\nBest,\nYour name`;
  if (channel === "linkedin") return `${hi} — came across ${lead.company} and noticed ${lead.hook}. We focus on ${lead.service.toLowerCase()} for teams like yours. ${ask}`;
  return `${hi}, it's [Your name]. Noticed ${lead.hook} on ${lead.company}'s site — I've got an idea that could help. ${ask}`;
}

const stages = ["Discover", "Analyze", "Outreach"] as const;

export function LandingDemo() {
  const [input, setInput] = useState("");
  const [scenario, setScenario] = useState<Scenario>(scenarios[0]!);
  const [query, setQuery] = useState(scenarios[0]!.query);
  const [thinking, setThinking] = useState(false);
  const [stage, setStage] = useState(0);
  const [leadIdx, setLeadIdx] = useState(0);
  const [channel, setChannel] = useState<Channel>("email");
  const [tone, setTone] = useState<Tone>("professional");
  const [typed, setTyped] = useState("");
  const timer = useRef<number | undefined>(undefined);
  const lead = scenario.leads[leadIdx] ?? scenario.leads[0]!;

  function run(text: string) {
    const q = text.trim();
    if (!q) return;
    const s = scenarios.find((x) => x.match.test(q)) ?? scenarios[scenarios.length - 1 - (q.length % scenarios.length)]!;
    setQuery(q); setInput(""); setThinking(true); setStage(0); setLeadIdx(0);
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => { setScenario(s); setThinking(false); }, 1100);
  }

  useEffect(() => () => window.clearTimeout(timer.current), []);

  const full = draft(lead, channel, tone);
  useEffect(() => {
    if (stage !== 2) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) { setTyped(full); return; }
    setTyped("");
    let i = 0;
    const id = window.setInterval(() => { i += 4; setTyped(full.slice(0, i)); if (i >= full.length) window.clearInterval(id); }, 16);
    return () => window.clearInterval(id);
  }, [full, stage]);

  return (
    <div className="mx-auto max-w-5xl text-left" aria-label="Interactive Rover demo with illustrative data">
      <form onSubmit={(e) => { e.preventDefault(); run(input); }} className="demo-input mx-auto max-w-3xl border border-border bg-card p-2 shadow-[var(--shadow-elevated)] sm:p-3">
        <div className="flex items-center gap-3 bg-secondary px-3 py-1.5 sm:px-4">
          <Sparkles className="size-5 shrink-0 text-primary" aria-hidden />
          <input value={input} onChange={(e) => setInput(e.target.value)} placeholder="Try it: who do you want to reach?" aria-label="Describe the leads you want" className="min-w-0 flex-1 bg-transparent py-2.5 text-sm font-medium outline-none placeholder:text-muted-foreground sm:text-base" maxLength={140} />
          <Button type="submit" size="icon" aria-label="Ask Rover" className="size-10 shrink-0"><ArrowUpRight className="size-4" /></Button>
        </div>
      </form>
      <div className="mx-auto mt-4 flex max-w-3xl flex-wrap justify-center gap-2">
        {scenarios.map((s) => (
          <button key={s.key} type="button" onClick={() => run(s.query)} className="border border-border bg-card/80 px-3 py-1.5 text-xs font-medium text-muted-foreground backdrop-blur hover:border-primary/40 hover:text-primary">{s.query}</button>
        ))}
      </div>

      <div className="mt-8 overflow-hidden border border-border bg-card shadow-[var(--shadow-elevated)]">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-4 py-3 sm:px-6">
          <div className="flex items-center gap-1" role="tablist" aria-label="Demo steps">
            {stages.map((s, i) => (
              <button key={s} role="tab" aria-selected={stage === i} type="button" disabled={thinking} onClick={() => setStage(i)} className={`flex items-center gap-2 px-3 py-1.5 text-xs font-semibold ${stage === i ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground"}`}>
                <span className={`flex size-4 items-center justify-center text-[10px] ${stage > i ? "" : ""}`}>{stage > i ? <Check className="size-3" /> : i + 1}</span>{s}
              </button>
            ))}
          </div>
          <span className="text-[11px] text-muted-foreground">Interactive demo · Illustrative data, not live results</span>
        </div>

        <div className="min-h-[380px]">
          {thinking ? (
            <div className="flex min-h-[380px] flex-col items-center justify-center gap-4 p-8 text-center">
              <div className="demo-orb" aria-hidden />
              <p className="text-sm font-semibold">Rover is reading “{query}”</p>
              <div className="flex flex-wrap justify-center gap-2 text-xs text-muted-foreground">
                {["Parsing industry", "Matching location", "Ranking decision-makers"].map((t, i) => <span key={t} className="demo-step border border-border px-2.5 py-1" style={{ animationDelay: `${i * 300}ms` }}>{t}</span>)}
              </div>
            </div>
          ) : stage === 0 ? (
            <div key={scenario.key + query} className="animate-demo-enter grid lg:grid-cols-[250px_minmax(0,1fr)]">
              <div className="border-b border-border bg-secondary/50 p-5 lg:border-r lg:border-b-0">
                <p className="flex items-center gap-2 text-xs font-semibold uppercase text-primary"><Compass className="size-3.5" /> Rover understood</p>
                <p className="mt-3 text-sm">“{query}”</p>
                <div className="mt-5 flex flex-wrap gap-2">{scenario.filters.map((f, i) => <span key={f} className="demo-chip border border-border bg-card px-2.5 py-1.5 text-xs font-medium" style={{ animationDelay: `${i * 90}ms` }}>{f}</span>)}</div>
              </div>
              <div>
                <p className="border-b border-border px-5 py-3 text-xs text-muted-foreground">Pick a lead to analyze it</p>
                {scenario.leads.map((l, i) => (
                  <button key={l.name} type="button" onClick={() => { setLeadIdx(i); setStage(1); }} className="demo-row group grid w-full gap-3 border-b border-border px-5 py-4 text-left last:border-b-0 hover:bg-accent/50 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center" style={{ animationDelay: `${i * 110}ms` }}>
                    <span className="flex min-w-0 items-center gap-3">
                      <span className="flex size-10 shrink-0 items-center justify-center bg-accent text-xs font-bold text-primary">{l.initials}</span>
                      <span className="min-w-0"><span className="block truncate text-sm font-semibold">{l.name}</span><span className="block truncate text-xs text-muted-foreground">{l.role} · {l.company} · {l.place}</span></span>
                    </span>
                    <span className="flex items-center gap-3">
                      <span className="bg-accent px-2 py-1 text-xs font-bold text-primary">{l.score}</span>
                      <span className="flex items-center gap-1 text-xs font-semibold text-primary">Analyze <ArrowRight className="size-3.5 transition-transform group-hover:translate-x-1" /></span>
                    </span>
                  </button>
                ))}
              </div>
            </div>
          ) : stage === 1 ? (
            <div key={lead.name} className="animate-demo-enter p-5 sm:p-7">
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div><p className="text-lg font-bold">{lead.company}</p><p className="text-sm text-muted-foreground">{lead.name} · {lead.role}</p></div>
                <ScoreRing score={lead.score} />
              </div>
              <div className="mt-6 grid gap-3 md:grid-cols-3">
                <EvidenceCard label="Observed" tone="text-success" text={lead.observed} d={0} />
                <EvidenceCard label="Inferred" tone="text-primary" text={lead.inferred} d={1} />
                <EvidenceCard label="Unknown" tone="text-muted-foreground" text={lead.unknown} d={2} />
              </div>
              <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-border pt-5">
                <p className="flex items-center gap-2 text-sm font-medium"><Target className="size-4 text-primary" /> Recommended: {lead.service}</p>
                <Button type="button" onClick={() => setStage(2)}>Write outreach <Send className="size-4" /></Button>
              </div>
            </div>
          ) : (
            <div key="out" className="animate-demo-enter grid lg:grid-cols-[220px_minmax(0,1fr)]">
              <div className="space-y-5 border-b border-border bg-secondary/50 p-5 lg:border-r lg:border-b-0">
                <div><p className="mb-2 text-xs font-semibold uppercase text-muted-foreground">Channel</p>
                  {([["email", Mail, "Email"], ["linkedin", Linkedin, "LinkedIn"], ["whatsapp", MessageCircle, "WhatsApp"]] as const).map(([k, Icon, label]) => (
                    <button key={k} type="button" onClick={() => setChannel(k)} className={`mb-1 flex w-full items-center gap-2 px-3 py-2 text-sm ${channel === k ? "bg-card font-semibold text-primary shadow-sm" : "text-muted-foreground hover:text-foreground"}`}><Icon className="size-4" />{label}</button>
                  ))}
                </div>
                <div><p className="mb-2 text-xs font-semibold uppercase text-muted-foreground">Tone</p>
                  <div className="flex flex-wrap gap-1.5">{(["professional", "direct", "casual"] as const).map((t) => <button key={t} type="button" onClick={() => setTone(t)} className={`border px-2.5 py-1 text-xs capitalize ${tone === t ? "border-primary bg-primary text-primary-foreground" : "border-border hover:border-primary/40"}`}>{t}</button>)}</div>
                </div>
              </div>
              <div className="flex flex-col p-5 sm:p-7">
                <p className="mb-3 flex items-center gap-2 text-xs text-muted-foreground"><ScanSearch className="size-3.5 text-primary" /> Built from the observed evidence for {lead.company}</p>
                <pre className="min-h-[200px] flex-1 whitespace-pre-wrap font-sans text-sm leading-7">{typed}<span className="demo-caret" aria-hidden /></pre>
                <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-border pt-5">
                  <span className="flex items-center gap-1.5 text-xs text-muted-foreground"><Eye className="size-3.5" /> You review and send — Rover never mass-emails.</span>
                  <Button asChild><Link to="/signup">Try it on real leads <ArrowRight className="size-4" /></Link></Button>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function ScoreRing({ score }: { score: number }) {
  const label = score >= 80 ? "High" : score >= 60 ? "Medium" : "Low";
  return (
    <div className="flex items-center gap-3">
      <div className="score-ring relative flex size-16 items-center justify-center" style={{ ["--score" as string]: score }}>
        <span className="relative text-lg font-bold text-primary">{score}</span>
      </div>
      <div><p className="text-xs font-semibold uppercase text-primary">{label} opportunity</p><p className="text-xs text-muted-foreground">out of 100</p></div>
    </div>
  );
}

function EvidenceCard({ label, text, tone, d }: { label: string; text: string; tone: string; d: number }) {
  return <div className="demo-row border border-border bg-background p-4" style={{ animationDelay: `${d * 120}ms` }}><p className={`text-xs font-bold uppercase ${tone}`}>{label}</p><p className="mt-2 text-sm leading-6 text-muted-foreground">{text}</p></div>;
}
