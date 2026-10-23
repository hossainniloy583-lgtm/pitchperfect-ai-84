import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { z } from "zod";
import { NOTICE_KINDS } from "./channels/rules";
export const getChannels=createServerFn({method:"POST"}).middleware([requireSupabaseAuth]).handler(async({context})=>{
  const {supabaseAdmin:sb}=await import("@/integrations/supabase/client.server");
  const {data:link,error}=await sb.from("channel_links").select("id,username,linked_at,last_seen_at,muted,quiet_hours,notifications").eq("user_id",context.userId).is("revoked_at",null).maybeSingle();if(error)throw new Error("Could not load channels.");
  return {configured:!!process.env["TELEGRAM_BOT_TOKEN"],link};
});
export const connectTelegram=createServerFn({method:"POST"}).middleware([requireSupabaseAuth]).handler(async({context})=>{
  const {enforceRateLimit}=await import("./rate-limit.server");await enforceRateLimit(context.userId,"write",undefined,true);
  const {telegram,registerTelegramWebhook}=await import("./channels/telegram-api.server");
  if(!process.env["TELEGRAM_BOT_TOKEN"])throw new Error("Add your Telegram bot token to connect");
  const {supabaseAdmin:sb}=await import("@/integrations/supabase/client.server");
  const {data:existing}=await sb.from("channel_links").select("id").eq("user_id",context.userId).is("revoked_at",null).maybeSingle();if(existing)throw new Error("Telegram is already connected.");
  await registerTelegramWebhook();
  const bot=await telegram<{username:string}>("getMe",{});
  if(!/^[a-zA-Z0-9_]+$/.test(bot.username))throw new Error("Telegram bot unavailable.");
  const {opaque,hash}=await import("./channels/crypto.server");const code=opaque(),expires_at=new Date(Date.now()+600000).toISOString();
  await sb.from("channel_link_codes").update({consumed_at:new Date().toISOString()}).eq("user_id",context.userId).is("consumed_at",null);
  const {error}=await sb.from("channel_link_codes").insert({user_id:context.userId,code_hash:hash(code),expires_at});if(error)throw new Error("Could not create Telegram link.");
  return {url:`https://t.me/${bot.username}?start=${code}`,expires_at};
});
export const updateChannel=createServerFn({method:"POST"}).middleware([requireSupabaseAuth]).inputValidator(d=>z.object({disconnect:z.boolean().optional(),muted:z.boolean().optional(),quiet_hours:z.object({start:z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),end:z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/)}).optional(),notifications:z.record(z.enum(NOTICE_KINDS),z.boolean()).optional(),test:z.boolean().optional()}).parse(d)).handler(async({data,context})=>{
  const {enforceRateLimit}=await import("./rate-limit.server");await enforceRateLimit(context.userId,"write",undefined,true);
  const {supabaseAdmin:sb}=await import("@/integrations/supabase/client.server");const {data:link}=await sb.from("channel_links").select("*").eq("user_id",context.userId).is("revoked_at",null).maybeSingle();if(!link)throw new Error("Telegram is not connected.");
  if(data.test){const {sendTelegram}=await import("./channels/telegram-api.server");await sendTelegram(link.external_chat_id,"Rover is connected. Nothing was sent to a prospect.");return {ok:true};}
  const {error}=await sb.from("channel_links").update({...data.muted!==undefined?{muted:data.muted}:{},...data.quiet_hours?{quiet_hours:data.quiet_hours}:{},...data.notifications?{notifications:{...(link.notifications as Record<string,boolean>),...data.notifications}}:{},...data.disconnect?{revoked_at:new Date().toISOString()}:{}}).eq("id",link.id).eq("user_id",context.userId).is("revoked_at",null);if(error)throw new Error("Could not save channel settings.");return {ok:true};
});