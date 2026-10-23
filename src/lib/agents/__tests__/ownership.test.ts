import { expect, it } from "vitest";
import { createClient } from "@supabase/supabase-js";
// Optional live regression: the fixture is created and removed by the verification workflow.
const session=process.env["LOVABLE_BROWSER_SUPABASE_SESSION_JSON"];
it.skipIf(!session)("a real foreign notebook is invisible and browser writes are denied",async()=>{
  const url=import.meta.env["VITE_SUPABASE_URL"];
  const key=import.meta.env["VITE_SUPABASE_PUBLISHABLE_KEY"];
  if(!url||!key)throw new Error("Public test configuration is required.");
  if(!session) throw new Error("A signed-in test session is required.");
  const parsed=JSON.parse(session) as {access_token:string;refresh_token:string;user:{id:string}};
  const client=createClient(url,key,{auth:{persistSession:false,autoRefreshToken:false},global:{headers:{Authorization:`Bearer ${parsed.access_token}`}}});
  const {supabaseAdmin}=await import("@/integrations/supabase/client.server");
  const fixture="46b8ca27-2c24-4d96-bc77-30e158cffae0";
  const foreign="81596de1-f939-4322-b4eb-8a2e12b4a66e";
  const inserted=await supabaseAdmin.from("agent_notes").insert({id:fixture,user_id:foreign,agent_id:"lead",body:"Phase A isolation fixture"}).select("id").single();
  expect(inserted.error).toBeNull();expect(inserted.data?.id).toBe(fixture);
  try {
  const {data,error}=await client.from("agent_notes").select("id").eq("id","46b8ca27-2c24-4d96-bc77-30e158cffae0");
  expect(error).toBeNull();expect(data).toEqual([]);
  const denied=await client.from("agent_notes").insert({user_id:parsed.user.id,agent_id:"lead",body:"browser write must fail"});
  expect(denied.error?.code).toBe("42501");
  } finally {await supabaseAdmin.from("agent_notes").delete().eq("id",fixture).eq("user_id",foreign); }
});