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
    const { planSearch, apolloSearch, LeadError } = await import("./leads.server");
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
        const { people, total } = await apolloSearch(filters);
        found = people.length;
        if (!people.length) {
          reply += "\n\nNo matching leads came back. Try a broader location, more roles, or different industry keywords.";
        } else {
          reply += `\n\nFound **${total.toLocaleString()}** matching people — showing the top ${people.length}. Click **Reveal** on a lead to get verified contact details.`;
        }
        // Save the message first to attach leads.
        const { data: msg } = await supabase
          .from("lead_chat_messages")
          .insert({ chat_id: chatId, user_id: userId, role: "assistant", content: reply, filters })
          .select("id")
          .single();
        if (people.length) {
          const rows = people.map((p) => ({
            user_id: userId,
            chat_id: chatId,
            message_id: msg?.id ?? null,
            apollo_person_id: p.id,
            first_name: p.first_name ?? null,
            last_name: p.last_name ?? p.last_name_obfuscated ?? null,
            title: p.title ?? null,
            company_name: p.organization?.name ?? null,
            company_domain: p.organization?.primary_domain ?? null,
            company_website: p.organization?.website_url ?? null,
            industry: p.organization?.industry ?? null,
          }));
          // Keep revealed data if the person was already revealed before.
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
    const { data: lead } = await supabase.from("leads").select("*").eq("id", data.leadId).maybeSingle();
    if (!lead) throw new Error("Lead not found");
    if (lead.revealed) return { ok: true as const, lead };

    const { ensureUsage } = await import("./usage.server");
    const usage = await ensureUsage(userId);
    if ((usage.lead_reveals_used ?? 0) >= (usage.lead_reveal_limit ?? 50))
      return { ok: false as const, error: "NO_LEAD_CREDITS" };

    const { apolloEnrich, LeadError } = await import("./leads.server");
    let m;
    try {
      m = await apolloEnrich(lead.apollo_person_id);
    } catch (e) {
      return { ok: false as const, error: e instanceof LeadError ? e.message : "Reveal failed." };
    }
    if (!m) return { ok: false as const, error: "No contact details are available for this person." };

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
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
        l.email && `Email: ${l.email}${l.email_status ? ` [${l.email_status}]` : ""}`,
        "Source: Rover lead finder (Apollo)",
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
