// Server-only helpers for the AI lead finder (Apollo + Lovable AI Gateway).
const APOLLO = "https://connector-gateway.lovable.dev/apollo";
const AI_URL = "https://ai.gateway.lovable.dev/v1/responses";
export const LEAD_MODEL = "openai/gpt-6-astra";

export const LEAD_LIMITS: Record<string, number> = { Free: 50, Starter: 200, Pro: 400, Agency: 5000 };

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

export async function apolloSearch(filters: LeadFilters, perPage = 15) {
  const url = new URL(`${APOLLO}/api/v1/mixed_people/api_search`);
  const p = url.searchParams;
  for (const [k, v] of Object.entries(filters)) {
    if (Array.isArray(v)) v.filter(Boolean).slice(0, 10).forEach((x) => p.append(`${k}[]`, String(x)));
    else if (typeof v === "string" && v.trim()) p.set(k, v.trim());
  }
  p.set("per_page", String(perPage));
  p.set("page", "1");
  const res = await fetch(url, { method: "POST", headers: apolloHeaders() });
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
): Promise<{ reply: string; search: LeadFilters | null }> {
  const key = process.env["LOVABLE_API_KEY"];
  if (!key) throw new LeadError("config", "AI is not configured.");
  const res = await fetch(AI_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json", "Lovable-API-Key": key, "X-Lovable-AIG-SDK": "fetch" },
    body: JSON.stringify({
      model: LEAD_MODEL,
      stream: true,
      store: false,
      reasoning: { effort: "low", summary: "auto" },
      include: ["reasoning.encrypted_content"],
      instructions: `${SYSTEM}\n\nAbout the user (their agency/services, use to pick sensible roles):\n${userContext}`,
      input: history.map((m) => ({ role: m.role, content: m.content })),
    }),
  });
  if (res.status === 429) throw new LeadError("rate_limit", "The AI is busy. Try again in a moment.");
  if (res.status === 402) throw new LeadError("ai_credits", "AI credits are exhausted for this workspace.");
  if (!res.ok || !res.body) {
    console.error("AI error", res.status, await res.text().catch(() => ""));
    throw new LeadError("ai", "The AI assistant is unavailable right now.");
  }
  // Consume the SSE stream server-side and collect output text.
  const reader = res.body.getReader();
  const dec = new TextDecoder();
  let buf = "";
  let text = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buf += dec.decode(value, { stream: true });
    const lines = buf.split("\n");
    buf = lines.pop() ?? "";
    for (const line of lines) {
      if (!line.startsWith("data:")) continue;
      const payload = line.slice(5).trim();
      if (!payload || payload === "[DONE]") continue;
      try {
        const ev = JSON.parse(payload) as { type?: string; delta?: string };
        if (ev.type === "response.output_text.delta" && ev.delta) text += ev.delta;
      } catch {
        /* ignore */
      }
    }
  }
  const cleaned = text.trim().replace(/^```(?:json)?/i, "").replace(/```$/, "").trim();
  try {
    const s = cleaned.indexOf("{");
    const e = cleaned.lastIndexOf("}");
    const parsed = JSON.parse(cleaned.slice(s, e + 1)) as { reply?: string; search?: LeadFilters | null };
    return { reply: parsed.reply || "Here's what I found.", search: parsed.search ?? null };
  } catch {
    return { reply: cleaned || "Sorry, I couldn't understand that. Could you rephrase?", search: null };
  }
}
