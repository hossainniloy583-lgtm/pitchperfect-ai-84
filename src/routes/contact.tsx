import { useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { Loader2, Mail, MessageSquare, Clock, CheckCircle2 } from "lucide-react";
import { MarketingNav, MarketingFooter } from "@/components/marketing";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { submitEnquiry, type EnquiryInput } from "@/lib/contact.functions";

export const Route = createFileRoute("/contact")({
  head: () => ({
    meta: [
      { title: "Contact — Rover" },
      {
        name: "description",
        content:
          "Questions about Rover, pricing, support or partnerships? Send us an enquiry and we'll get back to you.",
      },
      { property: "og:title", content: "Contact — Rover" },
      {
        property: "og:description",
        content:
          "Questions about Rover, pricing, support or partnerships? Send us an enquiry and we'll get back to you.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: ContactPage,
});

const TOPICS = [
  { value: "general", label: "General question" },
  { value: "sales", label: "Sales & pricing" },
  { value: "support", label: "Support" },
  { value: "partnership", label: "Partnership" },
] as const;

type FieldName = "name" | "email" | "message";

function FieldError({ message }: { message?: string | undefined }) {
  if (!message) return null;
  return <p className="mt-1 text-xs text-destructive">{message}</p>;
}

function ContactPage() {
  const send = useServerFn(submitEnquiry);
  const [form, setForm] = useState<EnquiryInput>({
    name: "",
    email: "",
    company: "",
    topic: "general",
    message: "",
    website: "",
  });
  const [errors, setErrors] = useState<Partial<Record<FieldName, string>>>({});
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState(false);

  function validate(): boolean {
    const next: Partial<Record<FieldName, string>> = {};
    if (form.name.trim().length < 2) next.name = "Please tell us your name";
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email.trim()))
      next.email = "Please enter a valid email address";
    if (form.message.trim().length < 10) next.message = "Please add a few more details";
    if (form.message.length > 2000) next.message = "Message must be under 2000 characters";
    setErrors(next);
    return Object.keys(next).length === 0;
  }

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!validate()) return;
    setSending(true);
    try {
      await send({ data: form });
      setSent(true);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Something went wrong. Please try again.");
    } finally {
      setSending(false);
    }
  }

  return (
    <div className="min-h-screen bg-background">
      <MarketingNav />
      <main className="mx-auto max-w-6xl px-5 py-16 sm:py-24">
        <div className="grid gap-12 lg:grid-cols-[1fr_1.2fr] lg:gap-16">
          {/* Intro */}
          <div data-reveal>
            <p className="text-sm font-medium uppercase tracking-widest text-primary">Contact</p>
            <h1 className="mt-2 font-heading text-4xl font-bold tracking-tight text-foreground sm:text-5xl">
              Let's talk
            </h1>
            <p className="mt-4 text-[15px] leading-relaxed text-muted-foreground">
              Questions about how Rover works, which plan fits your agency, or something not
              behaving as expected? Send us an enquiry and we'll get back to you.
            </p>

            <div className="mt-10 space-y-6">
              <div className="flex items-start gap-3">
                <div className="mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
                  <Mail className="size-4" />
                </div>
                <div>
                  <p className="text-sm font-medium text-foreground">Email</p>
                  <a
                    href="mailto:hossainniloy583@gmail.com"
                    className="text-sm text-muted-foreground transition-colors hover:text-foreground"
                  >
                    hossainniloy583@gmail.com
                  </a>
                </div>
              </div>
              <div className="flex items-start gap-3">
                <div className="mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
                  <MessageSquare className="size-4" />
                </div>
                <div>
                  <p className="text-sm font-medium text-foreground">What to include</p>
                  <p className="text-sm text-muted-foreground">
                    Your agency or workspace name and, for support issues, which page or feature
                    you were using.
                  </p>
                </div>
              </div>
              <div className="flex items-start gap-3">
                <div className="mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
                  <Clock className="size-4" />
                </div>
                <div>
                  <p className="text-sm font-medium text-foreground">Response time</p>
                  <p className="text-sm text-muted-foreground">
                    We usually reply within 1–2 business days.
                  </p>
                </div>
              </div>
            </div>
          </div>

          {/* Form */}
          <div data-reveal>
            <div className="rounded-2xl border border-border bg-card p-6 shadow-sm sm:p-8">
              {sent ? (
                <div className="flex flex-col items-center py-10 text-center">
                  <div className="flex size-14 items-center justify-center rounded-full bg-primary/10 text-primary">
                    <CheckCircle2 className="size-7" />
                  </div>
                  <h2 className="mt-5 font-heading text-2xl font-semibold text-foreground">
                    Message sent
                  </h2>
                  <p className="mt-2 max-w-sm text-sm text-muted-foreground">
                    Thanks, {form.name.split(" ")[0] || "there"} — we've received your enquiry and
                    will reply to {form.email} within 1–2 business days.
                  </p>
                  <Button
                    variant="outline"
                    className="mt-6"
                    onClick={() => {
                      setForm({
                        name: "",
                        email: "",
                        company: "",
                        topic: "general",
                        message: "",
                        website: "",
                      });
                      setSent(false);
                    }}
                  >
                    Send another message
                  </Button>
                </div>
              ) : (
                <form onSubmit={onSubmit} noValidate className="space-y-5">
                  <h2 className="font-heading text-xl font-semibold tracking-tight text-foreground">
                    Send an enquiry
                  </h2>

                  {/* Honeypot — hidden from real users */}
                  <div className="hidden" aria-hidden="true">
                    <label htmlFor="contact-website">Website</label>
                    <input
                      id="contact-website"
                      type="text"
                      tabIndex={-1}
                      autoComplete="off"
                      value={form.website ?? ""}
                      onChange={(e) => setForm((f) => ({ ...f, website: e.target.value }))}
                    />
                  </div>

                  <div className="grid gap-5 sm:grid-cols-2">
                    <div>
                      <Label htmlFor="contact-name">Name *</Label>
                      <Input
                        id="contact-name"
                        className="mt-1.5"
                        placeholder="Your name"
                        maxLength={100}
                        value={form.name}
                        onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
                        aria-invalid={!!errors.name}
                      />
                      <FieldError message={errors.name} />
                    </div>
                    <div>
                      <Label htmlFor="contact-email">Email *</Label>
                      <Input
                        id="contact-email"
                        type="email"
                        className="mt-1.5"
                        placeholder="you@agency.com"
                        maxLength={255}
                        value={form.email}
                        onChange={(e) => setForm((f) => ({ ...f, email: e.target.value }))}
                        aria-invalid={!!errors.email}
                      />
                      <FieldError message={errors.email} />
                    </div>
                  </div>

                  <div className="grid gap-5 sm:grid-cols-2">
                    <div>
                      <Label htmlFor="contact-company">
                        Company <span className="text-muted-foreground">(optional)</span>
                      </Label>
                      <Input
                        id="contact-company"
                        className="mt-1.5"
                        placeholder="Agency or company name"
                        maxLength={120}
                        value={form.company ?? ""}
                        onChange={(e) => setForm((f) => ({ ...f, company: e.target.value }))}
                      />
                    </div>
                    <div>
                      <Label htmlFor="contact-topic">Topic</Label>
                      <Select
                        value={form.topic}
                        onValueChange={(v) =>
                          setForm((f) => ({ ...f, topic: v as EnquiryInput["topic"] }))
                        }
                      >
                        <SelectTrigger id="contact-topic" className="mt-1.5 w-full">
                          <SelectValue placeholder="What's this about?" />
                        </SelectTrigger>
                        <SelectContent>
                          {TOPICS.map((t) => (
                            <SelectItem key={t.value} value={t.value}>
                              {t.label}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                  </div>

                  <div>
                    <Label htmlFor="contact-message">Message *</Label>
                    <Textarea
                      id="contact-message"
                      className="mt-1.5 min-h-32"
                      placeholder="Tell us what you need — the more detail, the better we can help."
                      maxLength={2000}
                      value={form.message}
                      onChange={(e) => setForm((f) => ({ ...f, message: e.target.value }))}
                      aria-invalid={!!errors.message}
                    />
                    <div className="mt-1 flex items-center justify-between">
                      <FieldError message={errors.message} />
                      <span className="ml-auto text-xs text-muted-foreground">
                        {form.message.length}/2000
                      </span>
                    </div>
                  </div>

                  <Button type="submit" size="lg" className="w-full" disabled={sending}>
                    {sending ? (
                      <>
                        <Loader2 className="size-4 animate-spin" />
                        Sending…
                      </>
                    ) : (
                      "Send message"
                    )}
                  </Button>
                  <p className="text-center text-xs text-muted-foreground">
                    By sending, you agree to our processing of this enquiry as described in our
                    Privacy Policy.
                  </p>
                </form>
              )}
            </div>
          </div>
        </div>
      </main>
      <MarketingFooter />
    </div>
  );
}
