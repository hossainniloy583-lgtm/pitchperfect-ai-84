import { it,expect } from "vitest";
import { createClient } from "@supabase/supabase-js";
import { hash,opaque } from "./crypto.server";
const session=process.env["LOVABLE_BROWSER_SUPABASE_SESSION_JSON"];
it.skipIf(!session)("real channel links isolate owners, hide chat IDs and atomically redeem codes",async()=>{
 if(!session)throw new Error("Session required");const parsed=JSON.parse(session) as {access_token:string;user:{id:string}};
 const {supabaseAdmin:sb}=await import("@/integrations/supabase/client.server");const url=import.meta.env["VITE_SUPABASE_URL"],key=import.meta.env["VITE_SUPABASE_PUBLISHABLE_KEY"];if(!url||!key)throw new Error("Configuration required");
 const client=createClient(url,key,{auth:{persistSession:false},global:{headers:{Authorization:`Bearer ${parsed.access_token}`}}});
 const owner=parsed.user.id,foreign=crypto.randomUUID(),id=crypto.randomUUID(),ownId=crypto.randomUUID(),code=opaque(),expired=opaque(),callback=opaque(),updateId=Date.now();
 try{
  expect((await sb.from("channel_links").insert({id,user_id:foreign,external_chat_id:`fixture:${id}`})).error).toBeNull();
  expect((await client.from("channel_links").select("id").eq("id",id)).data).toEqual([]);
  expect((await sb.from("channel_links").insert({id:ownId,user_id:owner,external_chat_id:`fixture:${ownId}`,revoked_at:new Date().toISOString()})).error).toBeNull();
  expect((await client.from("channel_links").select("id").eq("id",ownId)).data).toEqual([{id:ownId}]);
  expect((await client.from("channel_links").select("external_chat_id").eq("id",ownId)).error?.code).toBe("42501");
  expect((await client.from("channel_links").insert({user_id:owner,external_chat_id:"forged"})).error?.code).toBe("42501");
  expect((await sb.from("channel_link_codes").insert([{user_id:foreign,code_hash:hash(code),expires_at:new Date(Date.now()+600000).toISOString()},{user_id:foreign,code_hash:hash(expired),expires_at:new Date(Date.now()-1000).toISOString()}])).error).toBeNull();
  expect((await sb.rpc("redeem_telegram_link",{_hash:hash(expired),_chat:`expired:${id}`,_username:""})).data).toBeNull();
  await sb.from("channel_links").update({revoked_at:new Date().toISOString()}).eq("id",id);
  const first=await sb.rpc("redeem_telegram_link",{_hash:hash(code),_chat:`redeem:${id}`,_username:""});expect(first.error).toBeNull();expect(first.data).toBeTruthy();
  expect((await sb.rpc("redeem_telegram_link",{_hash:hash(code),_chat:`redeem:${id}`,_username:""})).data).toBeNull();
  expect((await sb.from("channel_callbacks").insert({id:callback,user_id:foreign,link_id:id,target_kind:"resume",operation:"resume",signature:"mock-only"})).error).toBeNull();
  const claims=await Promise.all([1,2].map(()=>sb.from("channel_callbacks").update({consumed_at:new Date().toISOString()}).eq("id",callback).is("consumed_at",null).select("id")));expect(claims.reduce((n,r)=>n+(r.data?.length??0),0)).toBe(1);
  expect((await sb.from("telegram_updates").insert({update_id:updateId})).error).toBeNull();expect((await sb.from("telegram_updates").insert({update_id:updateId})).error?.code).toBe("23505");
 }finally{
  await sb.from("channel_callbacks").delete().eq("id",callback);await sb.from("channel_link_codes").delete().in("code_hash",[hash(code),hash(expired)]);await sb.from("channel_links").delete().eq("user_id",foreign);await sb.from("channel_links").delete().eq("id",ownId);await sb.from("telegram_updates").delete().eq("update_id",updateId);
 }
},30000);