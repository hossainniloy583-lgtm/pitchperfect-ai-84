import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

export const listLeadChats = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { data } = await context.supabase
      .from("lead_chats")
      .select("id, title, updated_at")
      .order("updated_at", { ascending: false })
      .limit(50);
    return data ?? [];
  });

export const getLeadChat = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { id: string }) => z.object({ id: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    const [chat, msgs, leads] = await Promise.all([
      context.supabase.from("lead_chats").select("*").eq("id", data.id).maybeSingle(),
      context.supabase.from("lead_chat_messages").select("*").eq("chat_id", data.id).order("created_at"),
      context.supabase.from("leads").select("*").eq("chat_id", data.id).order("created_at"),
    ]);
    if (!chat.data) throw new Error("Chat not found");
    return { chat: chat.data, messages: msgs.data ?? [], leads: leads.data ?? [] };
  });

export const deleteLeadChat = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { id: string }) => z.object({ id: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    const { enforceRateLimit } = await import("./rate-limit.server");
    await enforceRateLimit(context.userId, "write");
    await context.supabase.from("lead_chats").delete().eq("id", data.id);
    return { ok: true };
  });

export const getLeadUsage = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { ensureUsage } = await import("./usage.server");
    const u = await ensureUsage(context.userId);
    return { used: u.lead_reveals_used ?? 0, limit: u.lead_reveal_limit ?? 50 };
  });

export const sendLeadMessage = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { chatId?: string | null; message: string }) =>
    z.object({ chatId: z.string().uuid().nullish(), message: z.string().trim().min(1).max(2000) }).parse(d),
  )
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;
    const { enforceRateLimit } = await import("./rate-limit.server");
    await enforceRateLimit(userId, "lead_search", "You're searching very quickly. Please wait a moment and try again.");

    const { planSearch, apolloSearch, webSearchLeads, LeadError } = await import("./leads.server");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    let chatId = data.chatId ?? null;
    if (!chatId) {
      const { data: c, error } = await supabase
        .from("lead_chats")
        .insert({ user_id: userId, title: data.message.slice(0, 60) })
        .select("id")
        .single();
      if (error || !c) throw new Error("Could not start chat");
      chatId = c.id;
    }
    await supabase.from("lead_chat_messages").insert({ chat_id: chatId, user_id: userId, role: "user", content: data.message });

    const [{ data: history }, { data: profile }, { data: services }] = await Promise.all([
      supabase.from("lead_chat_messages").select("role, content").eq("chat_id", chatId).order("created_at"),
      supabase.from("profiles").select("agency_name, account_type, target_industries, target_markets, client_size").eq("id", userId).maybeSingle(),
      supabase.from("user_services").select("service_name").eq("user_id", userId),
    ]);
    const ctx = `${JSON.stringify(profile ?? {})}; services: ${(services ?? []).map((s) => s.service_name).join(", ")}`;

    let reply: string;
    let filters = null;
    let found = 0;
    let errorCode: string | null = null;
    try {
      const plan = await planSearch(
        (history ?? []).map((m) => ({ role: m.role as "user" | "assistant", content: m.content })),
        ctx,
      );
      reply = plan.reply;
      filters = plan.search;
      if (filters) {
        // Source chain: Apollo first, then AI web research over public data.
        let source: "apollo" | "web" = "apollo";
        let people: Awaited<ReturnType<typeof apolloSearch>>["people"] = [];
        let webLeads: Awaited<ReturnType<typeof webSearchLeads>> = [];
        let total = 0;
        try {
          const r = await apolloSearch(filters);
          people = r.people;
          total = r.total;
        } catch (e) {
          if (e instanceof LeadError && (e.code === "config" || e.code === "apollo_access" || e.code === "rate_limit" || e.code === "apollo")) {
            console.warn("Apollo unavailable, falling back to web research:", e.code);
            source = "web";
            webLeads = await webSearchLeads(filters);
            total = webLeads.length;
          } else {
            throw e;
          }
        }
        found = source === "apollo" ? people.length : webLeads.length;
        if (!found) {
          reply += "\n\nNo matching leads came back. Try a broader location, more roles, or different industry keywords.";
        } else if (source === "apollo") {
          reply += `\n\nFound **${total.toLocaleString()}** matching people — showing the top ${people.length}. Click **Reveal** on a lead to get verified contact details.`;
        } else {
          reply += `\n\nFound **${webLeads.length}** businesses from public web sources. Click **Reveal** on a lead to look up its public contact details.`;
        }
        // Save the message first to attach leads.
        const { data: msg } = await supabase
          .from("lead_chat_messages")
          .insert({ chat_id: chatId, user_id: userId, role: "assistant", content: reply, filters })
          .select("id")
          .single();
        type LeadRow = {
          user_id: string;
          chat_id: string;
          message_id: string | null;
          apollo_person_id: string;
          source: string;
          first_name: string | null;
          last_name: string | null;
          title: string | null;
          company_name: string | null;
          company_domain: string | null;
          company_website: string | null;
          industry: string | null;
          city?: string | null;
          country?: string | null;
          email?: string | null;
          linkedin_url?: string | null;
          revealed?: boolean;
        };
        const rows: LeadRow[] =
          source === "apollo"
            ? people.map((p) => ({
                user_id: userId,
                chat_id: chatId,
                message_id: msg?.id ?? null,
                apollo_person_id: p.id,
                source: "apollo",
                first_name: p.first_name ?? null,
                last_name: p.last_name ?? p.last_name_obfuscated ?? null,
                title: p.title ?? null,
                company_name: p.organization?.name ?? null,
                company_domain: p.organization?.primary_domain ?? null,
                company_website: p.organization?.website_url ?? null,
                industry: p.organization?.industry ?? null,
              }))
            : webLeads.map((w) => ({
                user_id: userId,
                chat_id: chatId,
                message_id: msg?.id ?? null,
                apollo_person_id: `web:${(w.company_domain || w.company_name).toLowerCase().replace(/[^a-z0-9.-]+/g, "-")}`,
                source: "web",
                first_name: w.first_name ?? null,
                last_name: w.last_name ?? null,
                title: w.title ?? null,
                company_name: w.company_name,
                company_domain: w.company_domain ?? (w.company_website ? new URL(w.company_website).hostname.replace(/^www\./, "") : null),
                company_website: w.company_website ?? null,
                industry: w.industry ?? null,
                city: w.city ?? null,
                country: w.country ?? null,
                email: w.email ?? null,
                linkedin_url: w.linkedin_url ?? null,
                revealed: Boolean(w.email),
              }));
        if (rows.length) {
          // Keep revealed data if the lead was already saved before.
          const { data: existing } = await supabaseAdmin
            .from("leads")
            .select("apollo_person_id")
            .eq("user_id", userId)
            .in("apollo_person_id", rows.map((r) => r.apollo_person_id));
          const have = new Set((existing ?? []).map((e) => e.apollo_person_id));
          const fresh = rows.filter((r) => !have.has(r.apollo_person_id));
          if (fresh.length) await supabaseAdmin.from("leads").insert(fresh);
          if (have.size)
            await supabaseAdmin
              .from("leads")
              .update({ chat_id: chatId, message_id: msg?.id ?? null })
              .eq("user_id", userId)
              .in("apollo_person_id", [...have]);
        }
        await supabase.from("lead_chats").update({ updated_at: new Date().toISOString() }).eq("id", chatId);
        return { chatId, found, error: null };
      }
    } catch (e) {
      errorCode = e instanceof LeadError ? e.code : "unknown";
      reply = e instanceof LeadError ? `⚠️ ${e.message}` : "⚠️ Something went wrong. Please try again.";
      console.error("lead search failed", e);
    }
    await supabase.from("lead_chat_messages").insert({ chat_id: chatId, user_id: userId, role: "assistant", content: reply });
    await supabase.from("lead_chats").update({ updated_at: new Date().toISOString() }).eq("id", chatId);
    return { chatId, found, error: errorCode };
  });

export const revealLead = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { leadId: string }) => z.object({ leadId: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;
    const { enforceRateLimit } = await import("./rate-limit.server");
    await enforceRateLimit(userId, "lead_reveal", "You're revealing contacts very quickly. Please wait a moment and try again.");

    const { data: lead } = await supabase.from("leads").select("*").eq("id", data.leadId).maybeSingle();
    if (!lead) throw new Error("Lead not found");
    if (lead.revealed) return { ok: true as const, lead };

    const { ensureUsage } = await import("./usage.server");
    const usage = await ensureUsage(userId);
    if ((usage.lead_reveals_used ?? 0) >= (usage.lead_reveal_limit ?? 50))
      return { ok: false as const, error: "NO_LEAD_CREDITS" };

    const { apolloEnrich, webRevealLead, LeadError } = await import("./leads.server");
    const isWeb = lead.source === "web" || lead.apollo_person_id.startsWith("web:");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    if (isWeb) {
      let w;
      try {
        w = await webRevealLead(lead);
      } catch (e) {
        return { ok: false as const, error: e instanceof LeadError ? e.message : "Reveal failed." };
      }
      if (!w || (!w.email && !w.first_name && !w.linkedin_url))
        return { ok: false as const, error: "No public contact details were found for this business." };
      const { data: updated } = await supabaseAdmin
        .from("leads")
        .update({
          revealed: true,
          first_name: w.first_name ?? lead.first_name,
          last_name: w.last_name ?? lead.last_name,
          title: w.title ?? lead.title,
          email: w.email ?? lead.email,
          email_status: w.email ? "public_web" : lead.email_status,
          linkedin_url: w.linkedin_url ?? lead.linkedin_url,
          city: w.city ?? lead.city,
          country: w.country ?? lead.country,
          industry: w.industry ?? lead.industry,
          updated_at: new Date().toISOString(),
        })
        .eq("id", lead.id)
        .select()
        .single();
      // Credit is consumed only after a successful reveal.
      await supabaseAdmin
        .from("usage_periods")
        .update({ lead_reveals_used: (usage.lead_reveals_used ?? 0) + 1 })
        .eq("user_id", userId)
        .eq("billing_period", usage.billing_period);
      return { ok: true as const, lead: updated };
    }

    let m;
    try {
      m = await apolloEnrich(lead.apollo_person_id);
    } catch (e) {
      return { ok: false as const, error: e instanceof LeadError ? e.message : "Reveal failed." };
    }
    if (!m) return { ok: false as const, error: "No contact details are available for this person." };

    const org = m.organization ?? {};
    const { data: updated } = await supabaseAdmin
      .from("leads")
      .update({
        revealed: true,
        first_name: m.first_name ?? lead.first_name,
        last_name: m.last_name ?? lead.last_name,
        title: m.title ?? lead.title,
        email: m.email ?? null,
        email_status: m.email_status ?? null,
        linkedin_url: m.linkedin_url ?? null,
        city: m.city ?? null,
        country: m.country ?? null,
        company_name: org.name ?? lead.company_name,
        company_domain: org.primary_domain ?? lead.company_domain,
        company_website: org.website_url ?? lead.company_website,
        industry: org.industry ?? lead.industry,
        employee_count: org.estimated_num_employees ?? null,
        updated_at: new Date().toISOString(),
      })
      .eq("id", lead.id)
      .select()
      .single();
    // Credit is consumed only after a successful reveal.
    await supabaseAdmin
      .from("usage_periods")
      .update({ lead_reveals_used: (usage.lead_reveals_used ?? 0) + 1 })
      .eq("user_id", userId)
      .eq("billing_period", usage.billing_period);
    return { ok: true as const, lead: updated };
  });

const INDUSTRY_FALLBACK = "Other";

export const leadsToProspects = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { leadIds: string[] }) =>
    z.object({ leadIds: z.array(z.string().uuid()).min(1).max(50) }).parse(d),
  )
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;
    const { enforceRateLimit } = await import("./rate-limit.server");
    await enforceRateLimit(userId, "lead_import");

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: leads } = await supabase.from("leads").select("*").in("id", data.leadIds);
    const ids: string[] = [];
    for (const l of leads ?? []) {
      if (l.prospect_id) {
        ids.push(l.prospect_id);
        continue;
      }
      const website = l.company_website || (l.company_domain ? `https://${l.company_domain}` : null);
      const contact = [l.first_name, l.last_name].filter(Boolean).join(" ");
      const notes = [
        contact && `Contact: ${contact}${l.title ? ` (${l.title})` : ""}`,
        l.revealed && l.email && `Email: ${l.email}${l.email_status ? ` [${l.email_status}]` : ""}`,
        l.source === "web" ? "Source: Rover lead finder (public web)" : "Source: Rover lead finder (Apollo)",
      ]
        .filter(Boolean)
        .join("\n");
      const { data: p } = await supabase
        .from("prospects")
        .insert({
          user_id: userId,
          business_name: l.company_name || contact || "Unknown business",
          industry: l.industry || INDUSTRY_FALLBACK,
          website,
          linkedin: l.linkedin_url,
          city: l.city,
          country: l.country,
          notes,
        })
        .select("id")
        .single();
      if (p) {
        ids.push(p.id);
        await supabaseAdmin.from("leads").update({ prospect_id: p.id }).eq("id", l.id);
      }
    }
    return { prospectIds: ids };
  });
