import { createFileRoute, Link } from "@tanstack/react-router";
import { ArrowRight, ArrowUpRight, Check, ChevronRight, Compass, Eye, MessageSquareText, ScanSearch, Send, ShieldCheck, Target, Users } from "lucide-react";
import { Button } from "@/components/ui/button";
import { MarketingNav, MarketingFooter } from "@/components/marketing";
import { PricingCards } from "@/components/pricing-cards";
import { LandingDemo } from "@/components/landing-demo";
import { EtherealBackdrop } from "@/components/ethereal-backdrop";
import homLogo from "@/assets/hom-logo.png.asset.json";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "Rover — Find the right leads. Know what to say." },
      { name: "description", content: "Find B2B leads by talking to Rover. Discover decision-makers, analyze prospects with evidence, and write outreach that actually sounds like you." },
      { property: "og:title", content: "Rover — Find the right leads. Know what to say." },
      { property: "og:description", content: "Conversational lead finding, evidence-based prospect analysis and personalized outreach in one place." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: Landing,
});

const steps = [
  { icon: MessageSquareText, number: "01", title: "Tell Rover who you're after", description: "Describe an industry, geography, company size and the people you want to reach. Refine the search by talking naturally." },
  { icon: Users, number: "02", title: "Review your leads", description: "See matching decision-makers, save your searches and choose when to reveal available contact details using lead credits." },
  { icon: ScanSearch, number: "03", title: "Find the real opportunity", description: "Analyze a company's website. Rover separates what it observed from what it inferred and recommends services that fit what you offer." },
  { icon: Send, number: "04", title: "Reach out with purpose", description: "Turn those findings into an email or message with a concrete reason to connect. Edit, copy and track it from your workspace." },
];

function Landing() {
  return (
    <div className="landing-page relative min-h-screen">
      <EtherealBackdrop />
      <MarketingNav />
      <main className="relative">
        <section className="hero-ethereal relative overflow-hidden border-b border-border">
          <div className="absolute inset-x-0 top-0 h-px bg-primary/20" aria-hidden />
          <div className="mx-auto max-w-6xl px-5 pt-14 pb-16 sm:pt-20 sm:pb-20">
            <div className="mx-auto max-w-4xl text-center">
              <div className="hero-in flex items-center justify-center gap-2.5">
                <img src={homLogo.url} alt="House Of Misfits logo" className="size-6 shrink-0 object-contain brightness-0" loading="eager" />
                <span className="text-xs text-muted-foreground">A product of <span className="font-semibold text-foreground/80">House Of Misfits</span></span>
              </div>
              <span className="hero-in hero-d1 mt-5 inline-flex items-center gap-2 border border-primary/15 bg-accent/70 backdrop-blur px-3 py-1.5 text-[11px] font-bold uppercase text-primary sm:text-xs"><span className="size-1.5 rounded-full bg-primary motion-safe:animate-pulse" /> Meet a better way to prospect</span>
              <h1 className="hero-in hero-d2 mx-auto mt-7 max-w-4xl font-display text-[clamp(3rem,7vw,6.5rem)] leading-[0.98] font-bold text-foreground">Your next client starts with a <span className="text-shimmer">conversation.</span></h1>
              <p className="hero-in hero-d3 mx-auto mt-7 max-w-2xl text-base leading-relaxed text-muted-foreground sm:text-lg">Tell Rover who you want to reach. Find matching leads, understand their business and start every conversation with something worth saying.</p>
              <div className="hero-in hero-d4 mt-8 flex flex-wrap items-center justify-center gap-3">
                <Button asChild size="lg" className="h-12 px-6"><Link to="/signup">Start finding leads <ArrowRight className="size-4" /></Link></Button>
                <Button asChild size="lg" variant="outline" className="h-12 px-6"><a href="#how-it-works">See how it works <ChevronRight className="size-4" /></a></Button>
              </div>
              <p className="mt-4 text-xs text-muted-foreground">Start free · 10 prospect analyses · No credit card required</p>
            </div>
            <div id="demo" className="mt-12 scroll-mt-20 sm:mt-16" data-reveal>
              <p className="mb-4 text-center text-xs font-bold uppercase text-primary">Try Rover now — type a search or pick an example</p>
              <div className="glow-frame"><LandingDemo /></div>
            </div>
          </div>
        </section>

        <section id="product" className="scroll-mt-16 border-b border-border">
          <div className="mx-auto grid max-w-6xl gap-10 px-5 py-20 lg:grid-cols-[0.9fr_1.1fr] lg:gap-20 lg:py-28">
            <div data-reveal>
              <Eyebrow number="01" text="The lead finder" />
              <h2 className="mt-5 max-w-lg font-display text-4xl leading-tight font-bold sm:text-5xl">Less filtering.<br /><span className="text-primary">More finding.</span></h2>
              <p className="mt-6 max-w-lg leading-7 text-muted-foreground">Skip the maze of dropdowns. Tell Rover the industry, team size, location and role you're looking for. Keep the conversation going until the list feels right.</p>
              <div className="mt-8 space-y-4 border-t border-border pt-6 text-sm">
                <FeatureLine icon={MessageSquareText} text="Search in your own words" />
                <FeatureLine icon={Compass} text="Refine by industry, size, geography and role" />
                <FeatureLine icon={Eye} text="Reveal available contacts only when you choose" />
              </div>
              <Button asChild variant="link" className="mt-7 h-auto p-0 text-primary"><Link to="/signup">Explore lead finding <ArrowUpRight className="size-4" /></Link></Button>
            </div>
            <div className="relative min-w-0 border-y border-border bg-card py-6 lg:border-l lg:border-y-0 lg:py-4 lg:pl-10" data-reveal>
              <p className="mb-5 text-xs font-semibold uppercase text-muted-foreground">An example conversation</p>
              <div className="ml-auto max-w-[85%] border border-primary bg-primary px-5 py-4 text-sm leading-relaxed text-primary-foreground">Find agency founders in London with 10–50 employees.</div>
              <div className="mt-5 flex items-start gap-3"><span className="flex size-8 shrink-0 items-center justify-center bg-accent text-primary"><Compass className="size-4" /></span><div className="max-w-[85%] border border-border bg-secondary px-5 py-4 text-sm leading-relaxed">Got it. I'll look for founders at independent agencies in London with teams of 10–50. Want to narrow it to a particular kind of agency?</div></div>
              <div className="mt-5 ml-auto max-w-[75%] border border-primary bg-primary px-5 py-4 text-sm text-primary-foreground">Creative and design agencies.</div>
              <div className="mt-7 border border-border bg-background p-5">
                <div className="flex items-center justify-between gap-2"><span className="text-xs font-semibold uppercase text-primary">Search refined</span><span className="text-xs text-muted-foreground">Example only</span></div>
                <div className="mt-4 grid gap-3 sm:grid-cols-3"><MiniMetric label="Industry" value="Creative & design" /><MiniMetric label="Location" value="London" /><MiniMetric label="Company size" value="10–50" /></div>
              </div>
            </div>
          </div>
        </section>

        <section className="border-b border-border bg-card">
          <div className="mx-auto grid max-w-6xl gap-12 px-5 py-20 lg:grid-cols-[1.05fr_0.95fr] lg:items-center lg:gap-20 lg:py-28">
            <div className="order-2 lg:order-1" data-reveal>
              <div className="border border-border bg-background shadow-[var(--shadow-elevated)]">
                <div className="flex items-center justify-between border-b border-border px-5 py-4"><span className="text-sm font-semibold">Prospect report</span><span className="text-xs text-muted-foreground">Illustrative example</span></div>
                <div className="p-5 sm:p-7">
                  <div className="flex items-start justify-between gap-4"><div><p className="text-lg font-bold">Sample business</p><p className="mt-1 text-sm text-muted-foreground">Independent service company</p></div><div className="border border-success/25 bg-success/5 px-3 py-2 text-center"><strong className="block text-2xl text-success">84</strong><span className="text-[10px] font-semibold uppercase text-success">High opportunity</span></div></div>
                  <div className="mt-7 border-t border-border pt-5"><p className="text-xs font-semibold uppercase text-muted-foreground">Evidence and context</p><div className="mt-4 space-y-3"><Evidence label="Observed" text="The website has no visible booking flow." /><Evidence label="Inferred" text="An easier booking path may reduce friction for visitors." /><Evidence label="Unknown" text="Conversion rate is not publicly available." /></div></div>
                  <div className="mt-6 border-t border-border pt-5"><p className="text-xs font-semibold uppercase text-muted-foreground">Recommended service</p><div className="mt-3 flex items-center gap-2 text-sm font-medium"><Target className="size-4 text-primary" /> Website conversion optimization</div></div>
                </div>
              </div>
            </div>
            <div className="order-1 lg:order-2" data-reveal>
              <Eyebrow number="02" text="Prospect intelligence" />
              <h2 className="mt-5 font-display text-4xl leading-tight font-bold sm:text-5xl">A reason to reach out. <span className="text-primary">Not a guess.</span></h2>
              <p className="mt-6 leading-7 text-muted-foreground">Move a lead into your prospect workspace and get a clearer picture of where you could help. Rover audits accessible website content, scores the opportunity against your services and keeps observations separate from assumptions.</p>
              <div className="mt-7 flex items-start gap-3 border-l-2 border-primary pl-4 text-sm leading-relaxed text-muted-foreground"><ShieldCheck className="mt-0.5 size-5 shrink-0 text-primary" /><span>If a source can't be checked, Rover says so. It doesn't fill in the gaps with made-up facts.</span></div>
            </div>
          </div>
        </section>

        <section className="border-b border-border">
          <div className="mx-auto grid max-w-6xl gap-12 px-5 py-20 lg:grid-cols-[0.85fr_1.15fr] lg:items-center lg:gap-20 lg:py-28">
            <div data-reveal><Eyebrow number="03" text="Personalized outreach" /><h2 className="mt-5 font-display text-4xl leading-tight font-bold sm:text-5xl">Make the first message <span className="text-primary">count.</span></h2><p className="mt-6 leading-7 text-muted-foreground">Use what you actually learned to write a natural opening. Generate email, LinkedIn, Instagram, Facebook or WhatsApp drafts, adjust the tone and make every message your own before you send it.</p><p className="mt-6 text-sm font-medium text-primary">No mass sending. No generic templates. Just better starting points.</p></div>
            <div className="border border-border bg-card shadow-[var(--shadow-elevated)]" data-reveal><div className="flex items-center justify-between border-b border-border px-5 py-4"><span className="flex items-center gap-2 text-sm font-semibold"><MessageSquareText className="size-4 text-primary" /> Email draft</span><span className="text-xs text-muted-foreground">Illustrative example</span></div><div className="space-y-5 px-6 py-7 text-sm leading-7"><div className="border-b border-border pb-4"><span className="mr-3 text-muted-foreground">Subject</span> A thought about your booking flow</div><p>Hi there,</p><p>I came across your website and noticed visitors need to call to book an appointment. For people browsing outside business hours, an online booking option could make it easier to take the next step.</p><p>We help service businesses simplify that journey. Would it be useful if I shared a couple of ideas?</p><p>Best,<br />Your name</p></div><div className="flex flex-wrap gap-2 border-t border-border px-6 py-4 text-xs text-muted-foreground"><span className="border border-border px-2.5 py-1">Shorter</span><span className="border border-border px-2.5 py-1">More casual</span><span className="border border-border px-2.5 py-1">More professional</span></div></div>
          </div>
        </section>

        <section id="how-it-works" className="scroll-mt-16 border-b border-border bg-card"><div className="mx-auto max-w-6xl px-5 py-20 lg:py-28"><div data-reveal><Eyebrow number="04" text="The workflow" /><div className="mt-5 flex flex-wrap items-end justify-between gap-5"><h2 className="max-w-2xl font-display text-4xl leading-tight font-bold sm:text-5xl">From a question to a <span className="text-primary">real conversation.</span></h2><p className="max-w-xs leading-7 text-muted-foreground">One connected workspace from discovery to outreach.</p></div></div><div className="mt-14 grid gap-px border border-border bg-border md:grid-cols-2 lg:grid-cols-4">{steps.map(({ icon: Icon, number, title, description }) => <div key={number} className="bg-card p-6 sm:p-7" data-reveal><div className="flex items-center justify-between"><Icon className="size-6 text-primary" /><span className="text-xs font-semibold text-muted-foreground">{number} / 04</span></div><h3 className="mt-8 font-display text-xl font-bold">{title}</h3><p className="mt-3 text-sm leading-6 text-muted-foreground">{description}</p></div>)}</div></div></section>

        <section id="pricing" className="scroll-mt-16 border-b border-border"><div className="mx-auto max-w-6xl px-5 py-20 lg:py-28"><div data-reveal><Eyebrow number="05" text="Plans" /><h2 className="mt-5 font-display text-4xl font-bold sm:text-5xl">Start small. <span className="text-primary">Grow on purpose.</span></h2><p className="mt-4 max-w-xl leading-7 text-muted-foreground">Start with a free workspace and move up as your prospecting grows.</p></div><div className="mt-10" data-reveal><PricingCards /></div><p className="mt-5 text-xs text-muted-foreground">Lead contact reveals use separate lead credits. Paid checkout is not yet available.</p></div></section>

        <section className="bg-primary text-primary-foreground"><div className="mx-auto flex max-w-6xl flex-col items-start gap-8 px-5 py-20 sm:py-24 lg:flex-row lg:items-end lg:justify-between" data-reveal><div><p className="text-xs font-semibold uppercase text-primary-foreground/70">Ready when you are</p><h2 className="mt-5 max-w-2xl font-display text-4xl leading-tight font-bold sm:text-5xl">The right people. The right reason. The right first message.</h2></div><Button asChild size="lg" variant="secondary" className="h-12 shrink-0 px-6"><Link to="/signup">Get started free <ArrowRight className="size-4" /></Link></Button></div></section>
      </main>
      <MarketingFooter />
    </div>
  );
}

function Eyebrow({ number, text }: { number: string; text: string }) { return <div className="flex items-center gap-3 text-xs font-bold uppercase text-primary"><span className="flex size-7 items-center justify-center border border-primary/25">{number}</span>{text}</div>; }
function FeatureLine({ icon: Icon, text }: { icon: typeof Check; text: string }) { return <div className="flex items-center gap-3"><Icon className="size-4 shrink-0 text-primary" /><span>{text}</span></div>; }
function MiniMetric({ label, value }: { label: string; value: string }) { return <div><p className="text-[11px] text-muted-foreground">{label}</p><p className="mt-1 text-xs font-semibold">{value}</p></div>; }
function Evidence({ label, text }: { label: string; text: string }) { return <div className="grid gap-1 text-sm sm:grid-cols-[75px_1fr] sm:gap-3"><span className="font-semibold text-primary">{label}</span><span className="text-muted-foreground">{text}</span></div>; }