import { createFileRoute } from "@tanstack/react-router";
export const Route=createFileRoute("/api/public/telegram")({server:{handlers:{POST:async({request})=>{
  const {webhookAuthorized}=await import("@/lib/channels/crypto.server");
  if(!webhookAuthorized(request.headers.get("X-Telegram-Bot-Api-Secret-Token"),process.env["TELEGRAM_WEBHOOK_SECRET"]))return new Response("Unauthorized",{status:401});
  if(!process.env["TELEGRAM_BOT_TOKEN"])return new Response("Channel inactive",{status:503});
  if(Number(request.headers.get("content-length")??0)>16000)return new Response("Too large",{status:413});
  const raw=await request.text();if(raw.length>16000)return new Response("Too large",{status:413});
  const {updateSchema,processTelegramUpdate}=await import("@/lib/channels/telegram.server");
  let parsed:unknown;try{parsed=JSON.parse(raw);}catch{return new Response("Invalid update",{status:400});}
  const result=updateSchema.safeParse(parsed);if(!result.success)return new Response("Invalid update",{status:400});
  try{return Response.json({ok:true,result:await processTelegramUpdate(result.data)});}catch{return Response.json({ok:false},{status:503});}
}}}});