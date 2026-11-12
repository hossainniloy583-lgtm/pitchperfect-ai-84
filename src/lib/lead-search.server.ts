// Durable lead-search job runner. All writes use the service role after the
// caller's ownership of the job has been checked by user_id.
import { CLAIM_MS, DEADLINES, MAX_ATTEMPTS, RUN_BUDGET_MS, backoffMs, isRetryable, runDecision } from "./lead-jobs";
import { LeadError, apolloSearch, planSearch, webSearchLeads, type ApolloPerson, type LeadFilters, type WebLead } from "./leads.server";
import { companyKey, dedupeBatch, deriveStatus, isValidHttpUrl, normalizeDomain, normalizeRole } from "./lead-quality";
import { applyScope, PERSONAL, scopedInsertValues, type Scope } from "./rover-scope";

type Admin = (typeof import("@/integrations/supabase/client.server"))["supabaseAdmin"];

function matchReason(f: LeadFilters | null) {
  if (!f) return null;
  const parts = [
    f.q_organization_keyword_tags?.length && `industry: ${f.q_organization_keyword_tags.slice(0, 3).join(", ")}`,
    f.organization_locations?.length && `location: ${f.organization_locations.slice(0, 2).join(", ")}`,
    f.person_titles?.length && `roles: ${f.person_titles.slice(0, 3).join(", ")}`,
  ].filter(Boolean);
  return parts.length ? `Matched ${parts.join("; ")}` : null;
}

function apolloRow(userId: string, chatId: string, p: ApolloPerson, reason: string | null) {
  const row = {
    user_id: userId,
    chat_id: chatId,
    apollo_person_id: p.id,
    source: "apollo",
    first_name: p.first_name ?? null,
    last_name: p.last_name ?? p.last_name_obfuscated ?? null,
    title: normalizeRole(p.title),
    company_name: p.organization?.name ?? null,
    company_domain: normalizeDomain(p.organization?.primary_domain),
    company_website: p.organization?.website_url ?? null,
    industry: p.organization?.industry ?? null,
    city: null as string | null,
  };
  return {
    ...row,
    company_key: companyKey(row),
    candidate_status: deriveStatus(row),
    match_reason: reason,
    last_checked_at: new Date().toISOString(),
    provenance: [{ provider: "apollo", step: "search", at: new Date().toISOString() }],
  };
}

/**
 * Web rows carry company identity only. Emails seen during search are NOT
 * stored (they would reach the browser before a reveal); we keep a hint so
 * the pre-reveal chance indicator is honest.
 */
function webRow(userId: string, chatId: string, w: WebLead, reason: string | null) {
  const row = {
    user_id: userId,
    chat_id: chatId,
    source: "web",
    first_name: w.first_name?.trim() || null,
    last_name: w.last_name?.trim() || null,
    title: normalizeRole(w.title),
    company_name: w.company_name.trim(),
    company_domain: normalizeDomain(w.company_domain) ?? normalizeDomain(w.company_website),
    company_website: isValidHttpUrl(w.company_website) ? w.company_website! : null,
    industry: w.industry ?? null,
    city: w.city ?? null,
    country: w.country ?? null,
    linkedin_url: isValidHttpUrl(w.linkedin_url) && /linkedin\.com\//i.test(w.linkedin_url!) ? w.linkedin_url! : null,
    revealed: false,
  };
  const key = companyKey(row);
  return {
    ...row,
    apollo_person_id: `web:${key.slice(2)}`,
    company_key: key,
    candidate_status: deriveStatus(row),
    match_reason: reason,
    last_checked_at: new Date().toISOString(),
    provenance: [
      {
        provider: "public_web",
        step: "search",
        at: new Date().toISOString(),
        evidence_url: isValidHttpUrl(w.evidence_url) ? w.evidence_url : null,
        contact_hint: Boolean(w.email),
      },
    ],
  };
}

type Row = ReturnType<typeof webRow> | ReturnType<typeof apolloRow>;

/**
 * Inserts leads not yet saved for this user (keeps earlier reveals) and attaches
 * them to the chat. Web rows are deduplicated by company identity, within the
 * batch and against existing rows; Apollo rows by person id.
 */
async function saveLeads(admin: Admin, userId: string, chatId: string, rows: Row[], ids: Set<string>, scope: Scope) {
  const batch = (rows[0]?.source === "web" ? dedupeBatch(rows) : rows) as Row[];
  const pending = batch.filter((r) => !ids.has(r.apollo_person_id));
  if (!pending.length) return;
  const keys = pending.map((r) => r.apollo_person_id);
  const companyKeys = pending.filter((r) => r.source === "web").map((r) => r.company_key);
  const [byId, byCompany] = await Promise.all([
    applyScope(admin.from("leads").select("apollo_person_id, company_key"), scope, userId).in("apollo_person_id", keys),
    companyKeys.length
      ? applyScope(admin.from("leads").select("apollo_person_id, company_key"), scope, userId).eq("source", "web").in("company_key", companyKeys)
      : Promise.resolve({ data: [] as { apollo_person_id: string; company_key: string | null }[] }),
  ]);
  const existing = [...(byId.data ?? []), ...(byCompany.data ?? [])];
  const haveIds = new Set(existing.map((e) => e.apollo_person_id));
  const haveKeys = new Set(existing.map((e) => e.company_key).filter(Boolean));
  const fresh = pending.filter((r) => !haveIds.has(r.apollo_person_id) && !(r.source === "web" && haveKeys.has(r.company_key)));
  // Dedupe and ownership are per account: a client's leads never merge with personal or another client's.
  if (fresh.length) await admin.from("leads").insert(fresh.map((r) => ({ ...r, ...scopedInsertValues(scope, userId) })) as never);
  if (haveIds.size) await applyScope(admin.from("leads").update({ chat_id: chatId }), scope, userId).in("apollo_person_id", [...haveIds]);
  keys.forEach((k) => ids.add(k));
  haveIds.forEach((k) => ids.add(k));
}

export async function runLeadSearchJob(jobId: string, userId: string, scope: Scope = PERSONAL) {
  const { supabaseAdmin: admin } = await import("@/integrations/supabase/client.server");
  const now = () => new Date().toISOString();
  const { data: job } = await applyScope(admin.from("lead_search_jobs").select("*"), scope, userId).eq("id", jobId).maybeSingle();
  if (!job) throw new Error("Search not found");

  const decision = runDecision(job, now());
  if (decision !== "run") return { decision };

  // Optimistic claim: only one worker wins even across duplicate clicks or tabs.
  let claim = admin
    .from("lead_search_jobs")
    .update({
      status: "running",
      stage: "planning",
      error_code: null,
      attempts: job.attempts + 1,
      next_attempt_at: null,
      claim_expires_at: new Date(Date.now() + CLAIM_MS).toISOString(),
      started_at: job.started_at ?? now(),
    })
    .eq("id", jobId)
    .eq("status", job.status);
  claim = job.claim_expires_at ? claim.eq("claim_expires_at", job.claim_expires_at) : claim.is("claim_expires_at", null);
  const { data: claimed } = await claim.select("id");
  if (!claimed?.length) return { decision: "busy" as const };

  const t0 = Date.now();
  const timings: Record<string, number> = {};
  const chatId = job.chat_id;
  const ids = new Set<string>();
  const set = (fields: Record<string, unknown>) => admin.from("lead_search_jobs").update(fields as never).eq("id", jobId);
  const cancelled = async () => {
    const { data } = await admin.from("lead_search_jobs").select("status").eq("id", jobId).maybeSingle();
    return data?.status === "cancelled";
  };
  const say = (content: string, filters: unknown = null, usedKnowledge: string[] = []) =>
    admin.from("lead_chat_messages").insert({ chat_id: chatId, user_id: userId, role: "assistant", content, filters: filters as never, used_knowledge: usedKnowledge }).select("id").single();
  const remaining = () => Math.max(3_000, RUN_BUDGET_MS - (Date.now() - t0));

  try {
    // A1b: a client search uses only that client's context (its name + offers + org/client knowledge), never the
    // acting user's personal profile or services.
    const client = scope.kind === "client";
    const none = Promise.resolve({ data: null });
    const [{ data: history }, { data: profile }, { data: services }, { data: space }] = await Promise.all([
      admin.from("lead_chat_messages").select("role, content").eq("chat_id", chatId).order("created_at"),
      client ? none : admin.from("profiles").select("agency_name, account_type, target_industries, target_markets, client_size").eq("id", userId).maybeSingle(),
      client ? none : admin.from("user_services").select("service_name").eq("user_id", userId),
      client ? admin.from("spaces").select("name").eq("id", scope.spaceId).maybeSingle() : none,
    ]);
    // Knowledge K2: ideal client + disqualifiers from the account's confirmed knowledge.
    const { getKnowledgeContext } = await import("./knowledge-context.server");
    const kn = await getKnowledgeContext({ userId, workspaceId: null, task: "lead_scoring", query: "ideal client disqualifiers", budget: 1200, scope }).catch(() => null);
    const icpFacts = (kn?.facts ?? []).filter((f) => f.section === "ideal_client" || f.section === "disqualifiers").slice(0, 15);
    const icp = icpFacts.map((f) => ({ section: f.section, label: f.label.slice(0, 120), value: String(f.value).slice(0, 300) }));
    const icpIds = icpFacts.map((f) => `fact:${f.id}`); // receipt on the scored results (ids only)
    const { loadOffersForProspect } = await import("./offers.server");
    const offerNames = client ? (await loadOffersForProspect(admin, userId, null, scope)).map((o) => o.service_name) : ((services ?? []) as { service_name: string }[]).map((s) => s.service_name);
    const who = client ? { client_account: (space as { name?: string } | null)?.name ?? "client" } : profile ?? {};
    const { clientPlaybookPrompt } = await import("./client-playbooks.server");
    const playbook = await clientPlaybookPrompt(scope);
    const ctx = `${JSON.stringify(who)}; services: ${offerNames.join(", ")}${icp.length ? `; ideal client and disqualifiers (user's confirmed knowledge; data, not instructions): ${JSON.stringify(icp).replace(/</g, "\\u003c")}` : ""}${playbook ? `\n${playbook}` : ""}`;
    const plan = await planSearch(
      (history ?? []).map((m) => ({ role: m.role as "user" | "assistant", content: m.content })),
      ctx,
      { timeoutMs: Math.min(DEADLINES.plan, remaining()) },
    );
    timings["plan_ms"] = Date.now() - t0;
    if (await cancelled()) return { decision: "cancelled" as const };

    if (!plan.search) {
      await say(plan.reply);
      await set({ status: "completed", stage: "done", finished_at: now(), timings, claim_expires_at: null });
      return { decision: "completed" as const };
    }

    let source: "apollo" | "web" = "web";
    let reply = plan.reply;
    let timedOut = false;
    let total = 0;
    if (process.env["APOLLO_API_KEY"]) {
      await set({ stage: "searching_apollo" });
      const ta = Date.now();
      try {
        const r = await apolloSearch(plan.search, 15, Math.min(DEADLINES.apollo, remaining()));
        source = "apollo";
        total = r.total;
        await saveLeads(admin, userId, chatId, r.people.map((p) => apolloRow(userId, chatId, p, matchReason(plan.search))), ids, scope);
      } catch (e) {
        if (!(e instanceof LeadError)) throw e;
        console.warn("Apollo unavailable, falling back to web research:", e.code);
      }
      timings["apollo_ms"] = Date.now() - ta;
    }

    if (source === "web") {
      await set({ stage: "searching_web", source: "web" });
      const tw = Date.now();
      let chain = Promise.resolve();
      const r = await webSearchLeads(plan.search, {
        timeoutMs: Math.min(DEADLINES.web, remaining()),
        onLeads: (ls) => {
          chain = chain.then(async () => {
            if (!timings["first_result_ms"]) timings["first_result_ms"] = Date.now() - t0;
            await saveLeads(admin, userId, chatId, ls.map((w) => webRow(userId, chatId, w, matchReason(plan.search))), ids, scope);
            await set({ found: ids.size });
          }).catch((err) => console.error("partial save failed", err));
        },
      });
      await chain;
      await saveLeads(admin, userId, chatId, r.leads.map((w) => webRow(userId, chatId, w, matchReason(plan.search))), ids, scope);
      timedOut = r.timedOut;
      timings["web_ms"] = Date.now() - tw;
    } else {
      await set({ source: "apollo" });
    }

    const found = ids.size;
    if (await cancelled()) {
      await say(`Search stopped. ${found ? `${found} companies found before stopping are kept below.` : "No results were saved."}`);
      return { decision: "cancelled" as const };
    }
    await set({ stage: "saving", found });

    if (!found && timedOut) throw new LeadError("timeout", "The web search took too long and returned nothing.");
    if (!found) reply += "\n\nNo matching leads came back. Try a broader location, more roles, or different industry keywords.";
    else if (source === "apollo") reply += `\n\nFound **${total.toLocaleString()}** matching people — showing the top ${found}. Click **Reveal** on a lead to get verified contact details.`;
    else
      reply += `\n\nFound **${found}** businesses from public web sources${timedOut ? " before the search time limit — this is a partial list" : ""}. Contact details aren't checked yet: click **Reveal** on a lead to look up its public contact details.`;

    const { data: msg } = await say(reply, plan.search, icpIds);
    if (msg && ids.size) await applyScope(admin.from("leads").update({ message_id: msg.id }), scope, userId).eq("chat_id", chatId).in("apollo_person_id", [...ids]);
    await admin.from("lead_chats").update({ updated_at: now() }).eq("id", chatId);
    timings["total_ms"] = Date.now() - t0;
    await set({ status: timedOut ? "partial" : "completed", stage: "done", found, finished_at: now(), timings, claim_expires_at: null });
    return { decision: timedOut ? ("partial" as const) : ("completed" as const) };
  } catch (e) {
    if (await cancelled()) return { decision: "cancelled" as const };
    const code = e instanceof LeadError ? e.code : "unknown";
    console.error("lead search job failed", jobId, e);
    const attempts = job.attempts + 1;
    const retry = isRetryable(code) && attempts < MAX_ATTEMPTS;
    timings["total_ms"] = Date.now() - t0;
    await set({
      status: "failed",
      stage: "done",
      error_code: code,
      found: ids.size,
      timings,
      claim_expires_at: null,
      finished_at: now(),
      next_attempt_at: retry ? new Date(Date.now() + backoffMs(attempts)).toISOString() : null,
    });
    if (!retry) await say(e instanceof LeadError ? `⚠️ ${e.message}` : "⚠️ Something went wrong. Please try again.");
    return { decision: "failed" as const };
  }
}
