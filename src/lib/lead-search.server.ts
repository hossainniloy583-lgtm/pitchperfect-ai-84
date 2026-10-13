// Durable lead-search job runner. All writes use the service role after the
// caller's ownership of the job has been checked by user_id.
import { CLAIM_MS, DEADLINES, MAX_ATTEMPTS, RUN_BUDGET_MS, backoffMs, isRetryable, runDecision } from "./lead-jobs";
import { LeadError, apolloSearch, planSearch, webSearchLeads, type ApolloPerson, type WebLead } from "./leads.server";

type Admin = (typeof import("@/integrations/supabase/client.server"))["supabaseAdmin"];

function webId(w: WebLead) {
  return `web:${(w.company_domain || w.company_name).toLowerCase().replace(/[^a-z0-9.-]+/g, "-")}`;
}
function hostOf(u?: string | null) {
  try {
    return u ? new URL(u).hostname.replace(/^www\./, "") : null;
  } catch {
    return null;
  }
}

function apolloRow(userId: string, chatId: string, p: ApolloPerson) {
  return {
    user_id: userId,
    chat_id: chatId,
    apollo_person_id: p.id,
    source: "apollo",
    first_name: p.first_name ?? null,
    last_name: p.last_name ?? p.last_name_obfuscated ?? null,
    title: p.title ?? null,
    company_name: p.organization?.name ?? null,
    company_domain: p.organization?.primary_domain ?? null,
    company_website: p.organization?.website_url ?? null,
    industry: p.organization?.industry ?? null,
  };
}
function webRow(userId: string, chatId: string, w: WebLead) {
  return {
    user_id: userId,
    chat_id: chatId,
    apollo_person_id: webId(w),
    source: "web",
    first_name: w.first_name ?? null,
    last_name: w.last_name ?? null,
    title: w.title ?? null,
    company_name: w.company_name,
    company_domain: w.company_domain ?? hostOf(w.company_website),
    company_website: w.company_website ?? null,
    industry: w.industry ?? null,
    city: w.city ?? null,
    country: w.country ?? null,
    email: w.email ?? null,
    linkedin_url: w.linkedin_url ?? null,
    revealed: Boolean(w.email),
  };
}

/** Insert leads not yet saved for this user (keeps earlier reveals), and attach them to the chat. */
async function saveLeads(admin: Admin, userId: string, chatId: string, rows: ReturnType<typeof webRow>[] | ReturnType<typeof apolloRow>[], ids: Set<string>) {
  const pending = (rows as { apollo_person_id: string }[]).filter((r) => !ids.has(r.apollo_person_id));
  if (!pending.length) return;
  const keys = pending.map((r) => r.apollo_person_id);
  const { data: existing } = await admin.from("leads").select("apollo_person_id").eq("user_id", userId).in("apollo_person_id", keys);
  const have = new Set((existing ?? []).map((e) => e.apollo_person_id));
  const fresh = pending.filter((r) => !have.has(r.apollo_person_id));
  if (fresh.length) await admin.from("leads").insert(fresh as never);
  if (have.size) await admin.from("leads").update({ chat_id: chatId }).eq("user_id", userId).in("apollo_person_id", [...have]);
  keys.forEach((k) => ids.add(k));
}

export async function runLeadSearchJob(jobId: string, userId: string) {
  const { supabaseAdmin: admin } = await import("@/integrations/supabase/client.server");
  const now = () => new Date().toISOString();
  const { data: job } = await admin.from("lead_search_jobs").select("*").eq("id", jobId).eq("user_id", userId).maybeSingle();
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
  const say = (content: string, filters: unknown = null) =>
    admin.from("lead_chat_messages").insert({ chat_id: chatId, user_id: userId, role: "assistant", content, filters: filters as never }).select("id").single();
  const remaining = () => Math.max(3_000, RUN_BUDGET_MS - (Date.now() - t0));

  try {
    const [{ data: history }, { data: profile }, { data: services }] = await Promise.all([
      admin.from("lead_chat_messages").select("role, content").eq("chat_id", chatId).eq("user_id", userId).order("created_at"),
      admin.from("profiles").select("agency_name, account_type, target_industries, target_markets, client_size").eq("id", userId).maybeSingle(),
      admin.from("user_services").select("service_name").eq("user_id", userId),
    ]);
    const ctx = `${JSON.stringify(profile ?? {})}; services: ${(services ?? []).map((s) => s.service_name).join(", ")}`;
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
        await saveLeads(admin, userId, chatId, r.people.map((p) => apolloRow(userId, chatId, p)), ids);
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
            await saveLeads(admin, userId, chatId, ls.map((w) => webRow(userId, chatId, w)), ids);
            await set({ found: ids.size });
          }).catch((err) => console.error("partial save failed", err));
        },
      });
      await chain;
      await saveLeads(admin, userId, chatId, r.leads.map((w) => webRow(userId, chatId, w)), ids);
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

    const { data: msg } = await say(reply, plan.search);
    if (msg && ids.size) await admin.from("leads").update({ message_id: msg.id }).eq("user_id", userId).eq("chat_id", chatId).in("apollo_person_id", [...ids]);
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
