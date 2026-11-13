import { createFileRoute } from "@tanstack/react-router";
import { MarketingNav, MarketingFooter } from "@/components/marketing";

export const Route = createFileRoute("/terms")({
  head: () => ({
    meta: [
      { title: "Terms & Conditions — Rover" },
      {
        name: "description",
        content:
          "The terms that govern your use of Rover, including accounts, plan limits, acceptable use and billing.",
      },
      { property: "og:title", content: "Terms & Conditions — Rover" },
      {
        property: "og:description",
        content:
          "The terms that govern your use of Rover, including accounts, plan limits, acceptable use and billing.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: Terms,
});

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="mt-10" data-reveal>
      <h2 className="font-heading text-xl font-semibold tracking-tight text-foreground sm:text-2xl">
        {title}
      </h2>
      <div className="mt-3 space-y-3 text-[15px] leading-relaxed text-muted-foreground">
        {children}
      </div>
    </section>
  );
}

function Terms() {
  return (
    <div className="min-h-screen bg-background">
      <MarketingNav />
      <main className="mx-auto max-w-3xl px-5 py-16 sm:py-20">
        <p className="text-sm font-medium uppercase tracking-widest text-primary">Legal</p>
        <h1 className="mt-2 font-heading text-4xl font-bold tracking-tight text-foreground sm:text-5xl">
          Terms &amp; Conditions
        </h1>
        <p className="mt-4 text-muted-foreground">Last updated: September 28, 2026</p>

        <Section title="Agreement">
          <p>
            These terms are an agreement between you and Rover ("Rover", "we", "us"), a product
            of House Of Misfits. By creating an account or using Rover, you accept these terms.
            If you use Rover on behalf of a company, you confirm you have authority to bind that
            company to them.
          </p>
        </Section>

        <Section title="What Rover does">
          <p>
            Rover helps you research prospective clients, analyze their digital presence, score
            the opportunity and generate personalized outreach. Reports are generated with AI and
            reflect the evidence available at the time of analysis. They are decision support —
            not guarantees of business outcomes — and you remain responsible for verifying
            claims before you act on them.
          </p>
        </Section>

        <Section title="Accounts">
          <div>
            <p className="font-medium text-foreground">Eligibility.</p>
            <p>
              You must be at least 16 years old and able to form a binding contract. Keep your
              credentials secure; activity under your account is your responsibility.
            </p>
          </div>
          <div>
            <p className="font-medium text-foreground">Your data.</p>
            <p>
              You own the prospects, notes and outreach you create. You grant us a limited
              license to store and process it solely to operate the service for you.
            </p>
          </div>
          <div>
            <p className="font-medium text-foreground">Suspension.</p>
            <p>
              We may suspend or terminate accounts that breach these terms, abuse the service or
              put other users or our providers at risk.
            </p>
          </div>
        </Section>

        <Section title="Plans, credits and usage limits">
          <div>
            <p className="font-medium text-foreground">Limits.</p>
            <p>
              Each plan includes a monthly allowance of prospect analyses and lead contact
              reveals, and outreach generation allowances as shown on our pricing page. One
              analysis credit is consumed per successful analysis; failed or cancelled analyses
              consume no credits. Lead contact reveals use a separate credit pool.
            </p>
          </div>
          <div>
            <p className="font-medium text-foreground">Feature tiers.</p>
            <p>
              Features such as additional full reports, additional outreach channels and exports,
              the lead pipeline and the agency workflow unlock with the plan you purchase. Plan
              features are enforced on our servers and take effect on upgrade or downgrade.
            </p>
          </div>
        </Section>

        <Section title="Billing and payments">
          <div>
            <p className="font-medium text-foreground">Paid plans.</p>
            <p>
              When paid checkout is enabled, subscriptions renew automatically each billing cycle
              until cancelled. You can cancel at any time and keep access until the end of the
              paid period. Payments are processed by our payment provider; we do not store your
              card details.
            </p>
          </div>
          <div>
            <p className="font-medium text-foreground">Refunds.</p>
            <p>
              Except where required by law, fees already paid are non-refundable. If you believe
              you were billed in error, contact us and we will make it right.
            </p>
          </div>
        </Section>

        <Section title="Acceptable use">
          <p>You agree not to:</p>
          <ul className="list-disc space-y-1.5 pl-5">
            <li>Use Rover to send mass unsolicited email, LinkedIn automation or scraping bots.</li>
            <li>Fabricate, falsify or resell contact data or reports obtained through Rover.</li>
            <li>Attempt to access other users' data, bypass usage limits or probe the service for vulnerabilities.</li>
            <li>Use Rover in violation of anti-spam, data protection or telemarketing laws that apply to your outreach.</li>
            <li>Reverse engineer, overload or interfere with the service or its providers.</li>
          </ul>
        </Section>

        <Section title="AI-generated content">
          <p>
            Outreach and reports are AI-generated drafts based on observed and inferred evidence.
            You are responsible for reviewing them before sending, and for ensuring your use of
            any lead data complies with the law. We do not warrant that AI output is accurate,
            complete or fit for a particular purpose.
          </p>
        </Section>

        <Section title="Third-party services">
          <p>
            Rover relies on third-party providers for hosting, AI models, lead data and payments.
            Their availability and terms may change, which can affect specific features (for
            example, a lead data source reaching its quota). We will route around outages where
            we can, as with our multi-source lead search.
          </p>
        </Section>

        <Section title="Disclaimers and liability">
          <p>
            Rover is provided "as is" without warranties of any kind. To the maximum extent
            permitted by law, House Of Misfits is not liable for indirect, incidental or
            consequential damages, lost profits or lost data arising from your use of the
            service. Our total liability for any claim is limited to the amount you paid us in
            the twelve months before the claim.
          </p>
        </Section>

        <Section title="Termination">
          <p>
            You can stop using Rover and delete your account at any time. We may terminate or
            suspend access for material breach of these terms. Sections that should survive
            termination (ownership, disclaimers, liability) do so.
          </p>
        </Section>

        <Section title="Changes to these terms">
          <p>
            We may revise these terms as the product changes. For material changes we will
            notify you in the app or by email in advance. Continuing to use Rover after the new
            terms take effect means you accept them.
          </p>
        </Section>

        <Section title="Contact">
          <p>
            Questions about these terms? Email hossainniloy583@gmail.com.
          </p>
        </Section>
      </main>
      <MarketingFooter />
    </div>
  );
}
