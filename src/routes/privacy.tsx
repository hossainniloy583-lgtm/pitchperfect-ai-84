import { createFileRoute } from "@tanstack/react-router";
import { MarketingNav, MarketingFooter } from "@/components/marketing";

export const Route = createFileRoute("/privacy")({
  head: () => ({
    meta: [
      { title: "Privacy Policy — Rover" },
      {
        name: "description",
        content:
          "How Rover collects, uses and protects your information and the business data we analyze on your behalf.",
      },
      { property: "og:title", content: "Privacy Policy — Rover" },
      {
        property: "og:description",
        content:
          "How Rover collects, uses and protects your information and the business data we analyze on your behalf.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: PrivacyPolicy,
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

function PrivacyPolicy() {
  return (
    <div className="min-h-screen bg-background">
      <MarketingNav />
      <main className="mx-auto max-w-3xl px-5 py-16 sm:py-20">
        <p className="text-sm font-medium uppercase tracking-widest text-primary">Legal</p>
        <h1 className="mt-2 font-heading text-4xl font-bold tracking-tight text-foreground sm:text-5xl">
          Privacy Policy
        </h1>
        <p className="mt-4 text-muted-foreground">
          Last updated: September 28, 2026
        </p>

        <Section title="Who we are">
          <p>
            Rover ("Rover", "we", "us") is a prospecting and outreach platform operated by House
            Of Misfits. Rover helps freelancers and agencies research prospective clients,
            analyze their digital presence, generate opportunity reports and write personalized
            outreach. This policy explains what information we collect, how we use it, and the
            choices you have.
          </p>
        </Section>

        <Section title="Information we collect">
          <div>
            <p className="font-medium text-foreground">Account information.</p>
            <p>
              When you sign up we collect your name, email address and Google account profile
              details if you sign in with Google. We also record when you complete onboarding and
              the details you provide about your services.
            </p>
          </div>
          <div>
            <p className="font-medium text-foreground">Workspace content.</p>
            <p>
              We store the prospects you add, the notes and outreach messages you create, the
              saved lead searches from our lead finder, and your starred or exported reports.
            </p>
          </div>
          <div>
            <p className="font-medium text-foreground">Data you ask us to analyze.</p>
            <p>
              When you submit a prospect, we fetch publicly available information about that
              business — for example their website content and public listings — and pass it to
              AI models to produce an analysis. We treat submitted URLs as untrusted input and do
              not execute or follow instructions found inside fetched web content.
            </p>
          </div>
          <div>
            <p className="font-medium text-foreground">Usage and billing data.</p>
            <p>
              We track how many analyses, lead reveals and outreach generations you use within
              each billing period, and we keep records of your subscription tier and payment
              status.
            </p>
          </div>
          <div>
            <p className="font-medium text-foreground">Technical data.</p>
            <p>
              Like most web services, we log request metadata (such as IP address, browser type
              and timestamps) for security, abuse prevention and reliability.
            </p>
          </div>
        </Section>

        <Section title="How we use your information">
          <ul className="list-disc space-y-1.5 pl-5">
            <li>To provide the service: running searches, analyses, reports and outreach generation.</li>
            <li>To manage your account, plan limits and credit usage.</li>
            <li>To improve reliability, prevent abuse and investigate issues you report.</li>
            <li>To communicate service updates and, where you have opted in, product news.</li>
          </ul>
          <p>
            We do not sell your personal information, and we do not use your workspace content to
            train third-party AI models.
          </p>
        </Section>

        <Section title="AI processing">
          <p>
            Rover's analysis and lead features send the information you submit — along with
            publicly available data about the business — to AI model providers through our AI
            gateway. Evidence in reports is labeled as observed, inferred or unknown, and the AI
            is instructed never to fabricate contact details. If a prospect's social profile
            could not be fetched, the report says so rather than guessing.
          </p>
        </Section>

        <Section title="Lead finder data sources">
          <p>
            Our lead finder queries third-party business data providers (currently Apollo, with
            automatic AI web research over public sources as a fallback) and returns information
            businesses have published about themselves. Contact details are only surfaced when a
            source publicly lists them or confirms them through verification. You are responsible
            for using that information in compliance with applicable marketing and privacy laws
            in your jurisdiction.
          </p>
        </Section>

        <Section title="Data sharing">
          <p>
            We share data only with the service providers needed to run Rover: our hosting and
            database provider, our payment processor (for billing, when paid plans are active),
            our AI gateway and model providers, and lead data sources you trigger. These
            providers process data on our behalf under their own terms and do not use it for
            their own marketing.
          </p>
        </Section>

        <Section title="Data retention and deletion">
          <p>
            Your workspace data is retained while your account is active. You can delete
            individual prospects, chats and messages at any time. When you delete your account or
            request deletion, we remove your workspace data, including analyses, saved leads and
            outreach messages, within 30 days, except where we must keep records for legal or
            billing purposes.
          </p>
        </Section>

        <Section title="Security">
          <p>
            We protect your data in transit and at rest, restrict database access with
            row-level security so users can only reach their own workspace, and enforce plan
            limits and permissions on the server. No method of storage or transmission is
            completely secure, but we review and harden our setup regularly.
          </p>
        </Section>

        <Section title="Your rights">
          <p>
            Depending on where you live, you may have rights to access, correct, export or delete
            your personal information, and to object to certain processing. To exercise any of
            these rights, contact us using the details below and we will respond within a
            reasonable time frame.
          </p>
        </Section>

        <Section title="Changes to this policy">
          <p>
            We may update this policy as Rover evolves. If a change is significant, we will
            notify you in the app or by email before it takes effect. Continuing to use Rover
            after an update means you accept the revised policy.
          </p>
        </Section>

        <Section title="Contact">
          <p>
            Questions about this policy? Email us at hossainniloy583@gmail.com and we will get
            back to you.
          </p>
        </Section>
      </main>
      <MarketingFooter />
    </div>
  );
}
