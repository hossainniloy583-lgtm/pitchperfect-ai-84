// Server-only helpers for the AI lead finder (Apollo + Lovable AI Gateway).
import { extractCompleteLeads } from "./lead-jobs";
const APOLLO = "https://connector-gateway.lovable.dev/apollo";
const AI_URL = "https://ai.gateway.lovable.dev/v1/responses";
export const LEAD_MODEL = "openai/gpt-6-astra";


export class LeadError extends Error {
  code: string;
  constructor(code: string, message: string) {
    super(message);
    this.code = code;
  }
}

export type LeadFilters = {
  person_titles?: string[];
  person_seniorities?: string[];
  person_locations?: string[];
  organization_locations?: string[];
  organization_num_employees_ranges?: string[];
  q_organization_keyword_tags?: string[];
  q_keywords?: string;
};

function apolloHeaders() {
  const lk = process.env["LOVABLE_API_KEY"];
  const ak = process.env["APOLLO_API_KEY"];
  if (!lk || !ak) throw new LeadError("config", "Lead search is not configured.");
  return { Authorization: `Bearer ${lk}`, "X-Connection-Api-Key": ak, "Content-Type": "application/json" };
}

async function apolloFail(res: Response): Promise<never> {
  const body = await res.text().catch(() => "");
  console.error("Apollo error", res.status, body);
  if (res.status === 429) throw new LeadError("rate_limit", "The lead database is busy. Try again in a minute.");
  if (res.status === 401 || res.status === 403)
    throw new LeadError("apollo_access", "Lead search is not available on the connected Apollo plan yet. The account owner needs to upgrade Apollo to a paid plan.");
  throw new LeadError("apollo", `Lead search failed (${res.status}).`);
}

export type ApolloPerson = {
  id: string;
  first_name?: string;
  last_name?: string;
  last_name_obfuscated?: string;
  title?: string;
  organization?: { name?: string; primary_domain?: string; website_url?: string; industry?: string };
};

export async function apolloSearch(filters: LeadFilters, perPage = 15, timeoutMs = 8_000) {
  const url = new URL(`${APOLLO}/api/v1/mixed_people/api_search`);
  const p = url.searchParams;
  for (const [k, v] of Object.entries(filters)) {
    if (Array.isArray(v)) v.filter(Boolean).slice(0, 10).forEach((x) => p.append(`${k}[]`, String(x)));
    else if (typeof v === "string" && v.trim()) p.set(k, v.trim());
  }
  p.set("per_page", String(perPage));
  p.set("page", "1");
  const headers = apolloHeaders();
  let res: Response;
  try {
    res = await fetch(url, { method: "POST", headers, signal: AbortSignal.timeout(timeoutMs) });
  } catch {
    throw new LeadError("apollo", "The lead database did not respond in time.");
  }
  if (!res.ok) await apolloFail(res);
  const data = (await res.json()) as { people?: ApolloPerson[]; total_entries?: number };
  return { people: data.people ?? [], total: data.total_entries ?? 0 };
}

export type ApolloMatch = {
  id?: string;
  first_name?: string;
  last_name?: string;
  title?: string;
  email?: string | null;
  email_status?: string | null;
  linkedin_url?: string | null;
  city?: string | null;
  country?: string | null;
  organization?: {
    name?: string;
    primary_domain?: string;
    website_url?: string;
    industry?: string;
    estimated_num_employees?: number;
  } | null;
};

export async function apolloEnrich(personId: string): Promise<ApolloMatch | null> {
  const res = await fetch(`${APOLLO}/api/v1/people/bulk_match`, {
    method: "POST",
    headers: apolloHeaders(),
    body: JSON.stringify({ details: [{ id: personId }], reveal_personal_emails: false }),
  });
  if (!res.ok) await apolloFail(res);
  const data = (await res.json()) as { matches?: (ApolloMatch | null)[] };
  return data.matches?.[0] ?? null;
}

// ============= Fallback source: AI web research over public data =============
// Used when Apollo is unavailable (plan limits, rate limits). Finds real
// businesses from public web sources — never fabricates leads.

export type WebLead = {
  first_name?: string | null;
  last_name?: string | null;
  title?: string | null;
  company_name: string;
  company_website?: string | null;
  company_domain?: string | null;
  industry?: string | null;
  city?: string | null;
  country?: string | null;
  email?: string | null;
  linkedin_url?: string | null;
  evidence_url?: string | null;
};

const WEB_SYSTEM = `You are Rover's lead researcher. Using web search, find REAL businesses matching the user's criteria (industry, location, size, roles). Only include businesses you actually found in search results — never invent names, websites, emails or people. If you cannot find enough real results, return fewer leads rather than making any up.

Return ONLY valid JSON:
{
  "leads": [
    {
      "company_name": string,          // real business name from search results
      "company_website": string|null,  // official website URL
      "industry": string|null,
      "city": string|null,
      "country": string|null,
      "first_name": string|null,       // owner/decision-maker only if publicly listed
      "last_name": string|null,
      "title": string|null,
      "email": string|null,            // only a publicly listed business email
      "linkedin_url": string|null,
      "evidence_url": string|null      // the page where you found this business
    }
  ]
}
Aim for up to 12 leads. Prefer businesses with an official website.`;

type AIOpts = { timeoutMs?: number | undefined; signal?: AbortSignal | undefined; onText?: (text: string) => void };

/** Streams a Responses call. On deadline/abort it returns what arrived so far with timedOut=true. */
async function callAIStream(body: Record<string, unknown>, opts: AIOpts = {}): Promise<{ text: string; timedOut: boolean }> {
  const key = process.env["LOVABLE_API_KEY"];
  if (!key) throw new LeadError("config", "AI is not configured.");
  const signals = [opts.signal, opts.timeoutMs ? AbortSignal.timeout(opts.timeoutMs) : undefined].filter(Boolean) as AbortSignal[];
  const signal = signals.length > 1 ? AbortSignal.any(signals) : signals[0];
  let text = "";
  let res: Response;
  try {
    res = await fetch(AI_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json", "Lovable-API-Key": key, "X-Lovable-AIG-SDK": "fetch" },
      body: JSON.stringify({ model: LEAD_MODEL, stream: true, store: false, ...body }),
      signal: signal ?? null,
    });
  } catch (e) {
    if (signal?.aborted) return { text: "", timedOut: true };
    throw e;
  }
  if (res.status === 429) throw new LeadError("rate_limit", "The AI is busy. Try again in a moment.");
  if (res.status === 402) throw new LeadError("ai_credits", "AI credits are exhausted for this workspace.");
  if (!res.ok || !res.body) {
    console.error("AI error", res.status, await res.text().catch(() => ""));
    throw new LeadError("ai", "The AI assistant is unavailable right now.");
  }
  const reader = res.body.getReader();
  const dec = new TextDecoder();
  let buf = "";
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      buf += dec.decode(value, { stream: true });
      const lines = buf.split("\n");
      buf = lines.pop() ?? "";
      let grew = false;
      for (const line of lines) {
        if (!line.startsWith("data:")) continue;
        const payload = line.slice(5).trim();
        if (!payload || payload === "[DONE]") continue;
        try {
          const ev = JSON.parse(payload) as { type?: string; delta?: string };
          if (ev.type === "response.output_text.delta" && ev.delta) {
            text += ev.delta;
            grew = true;
          }
        } catch {
          /* ignore */
        }
      }
      if (grew) opts.onText?.(text);
    }
  } catch (e) {
    if (signal?.aborted) return { text, timedOut: true };
    throw e;
  }
  return { text, timedOut: false };
}

async function callAI(body: Record<string, unknown>, opts: AIOpts = {}): Promise<string> {
  const r = await callAIStream(body, opts);
  if (r.timedOut) throw new LeadError("timeout", "The AI took too long to respond. Please try again.");
  return r.text;
}

function parseJson<T>(text: string): T | null {
  const cleaned = text.trim().replace(/^```(?:json)?/i, "").replace(/```$/, "").trim();
  try {
    const s = cleaned.indexOf("{");
    const e = cleaned.lastIndexOf("}");
    if (s < 0 || e < 0) return null;
    return JSON.parse(cleaned.slice(s, e + 1)) as T;
  } catch {
    return null;
  }
}

export async function webSearchLeads(
  filters: LeadFilters,
  opts: { timeoutMs?: number | undefined; signal?: AbortSignal | undefined; onLeads?: (leads: WebLead[]) => void } = {},
): Promise<{ leads: WebLead[]; timedOut: boolean }> {
  const criteria = [
    filters.q_organization_keyword_tags?.length && `Industry/keywords: ${filters.q_organization_keyword_tags.join(", ")}`,
    filters.organization_locations?.length && `Location: ${filters.organization_locations.join(", ")}`,
    filters.organization_num_employees_ranges?.length && `Company size (employees): ${filters.organization_num_employees_ranges.join(", ")}`,
    filters.person_titles?.length && `Roles to look for: ${filters.person_titles.join(", ")}`,
    filters.q_keywords && `Extra keywords: ${filters.q_keywords}`,
  ]
    .filter(Boolean)
    .join("\n");
  const clean = (ls: WebLead[]) => ls.filter((l) => typeof l?.company_name === "string" && l.company_name.trim()).slice(0, 12);
  let seen = 0;
  const r = await callAIStream(
    {
      instructions: WEB_SYSTEM,
      reasoning: { effort: "low" },
      tools: [{ type: "web_search" }],
      input: [{ role: "user", content: `Find businesses matching:\n${criteria || "General B2B prospects"}` }],
    },
    {
      timeoutMs: opts.timeoutMs,
      signal: opts.signal,
      onText: (t) => {
        const ls = clean(extractCompleteLeads<WebLead>(t));
        if (ls.length > seen) {
          seen = ls.length;
          opts.onLeads?.(ls);
        }
      },
    },
  );
  const parsed = r.timedOut ? null : parseJson<{ leads?: WebLead[] }>(r.text);
  const leads = clean(parsed?.leads ?? extractCompleteLeads<WebLead>(r.text));
  return { leads, timedOut: r.timedOut };
}

// Reveal contact details for a web-sourced lead from its public website.
export async function webRevealLead(lead: {
  company_name: string | null;
  company_website: string | null;
  company_domain: string | null;
  first_name?: string | null;
  last_name?: string | null;
}): Promise<(Partial<WebLead> & { phone?: string | null; source_url?: string | null }) | null> {
  const target = lead.company_website || (lead.company_domain ? `https://${lead.company_domain}` : null);
  if (!target && !lead.company_name) return null;
  const text = await callAI({
    instructions: `You are Rover's contact researcher. Using web search, find publicly listed contact details for the given business. Only return details you actually found on public pages (the business website, public directories). Never guess or construct email addresses or name-based email patterns (like firstname@domain). Never invent a person. If nothing is listed, return nulls. "source_url" must be the exact public page where the email or phone appears. Return ONLY valid JSON: {"email": string|null, "phone": string|null, "source_url": string|null, "first_name": string|null, "last_name": string|null, "title": string|null, "linkedin_url": string|null, "city": string|null, "country": string|null, "industry": string|null}`,
    tools: [{ type: "web_search" }],
    input: [
      {
        role: "user",
        content: `Business: ${lead.company_name ?? "unknown"}\nWebsite: ${target ?? "unknown"}\nKnown contact: ${[lead.first_name, lead.last_name].filter(Boolean).join(" ") || "unknown"}`,
      },
    ],
  });
  return parseJson<Partial<WebLead> & { phone?: string | null; source_url?: string | null }>(text);
}

const SYSTEM = `You are Rover's lead-finding assistant for agencies and freelancers. You talk with the user like a helpful sales researcher and turn their needs into a B2B people search in the Apollo database.

Understand: target industry/keywords, company size, geography, and the decision-maker roles to contact. Ask at most one short clarifying question when something essential is missing (usually industry OR geography). If the user gives enough to search, search immediately. Sensible defaults: owners, founders, CEOs, marketing heads for small businesses.

Return ONLY valid JSON:
{
  "reply": "short, friendly message to the user in markdown (1-3 sentences). If searching, summarise the criteria you used.",
  "search": null | {
    "person_titles": string[],            // e.g. ["owner","founder","marketing manager"]
    "person_seniorities": string[],       // subset of: owner, founder, c_suite, partner, vp, head, director, manager
    "organization_locations": string[],   // e.g. ["London, United Kingdom","Texas, US"]
    "organization_num_employees_ranges": string[], // Apollo format "min,max" e.g. ["1,10","11,50"]
    "q_organization_keyword_tags": string[], // industry keywords e.g. ["dentist","dental clinic"]
    "q_keywords": string                    // optional extra keywords, or ""
  }
}
When refining ("more", "only in Berlin", "bigger companies"), rebuild the full search from the whole conversation. Never invent leads yourself; the database returns them.`;

export async function planSearch(
  history: { role: "user" | "assistant"; content: string }[],
  userContext: string,
  opts: AIOpts = {},
): Promise<{ reply: string; search: LeadFilters | null }> {
  const text = await callAI({
    reasoning: { effort: "low", summary: "auto" },
    include: ["reasoning.encrypted_content"],
    instructions: `${SYSTEM}\n\nAbout the user (their agency/services, use to pick sensible roles):\n${userContext}`,
    input: history.map((m) => ({ role: m.role, content: m.content })),
  }, opts);
  const parsed = parseJson<{ reply?: string; search?: LeadFilters | null }>(text);
  if (parsed) return { reply: parsed.reply || "Here's what I found.", search: parsed.search ?? null };
  return { reply: text.trim() || "Sorry, I couldn't understand that. Could you rephrase?", search: null };
}
