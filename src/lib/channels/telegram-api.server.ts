import { safeTelegramText } from "./rules";
export const APP_URL="https://pitchperfect-ai-84.lovable.app";
export async function telegram<T>(method:string,body:Record<string,unknown>):Promise<T> {
  const token=process.env["TELEGRAM_BOT_TOKEN"];
  if(!token)throw new Error("Add your Telegram bot token to connect");
  // Never log request URLs, tokens, message bodies or provider responses.
  let response:Response;
  try {response=await fetch(`https://api.telegram.org/bot${token}/${method}`,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body),signal:AbortSignal.timeout(12000)});}catch{throw new Error("Telegram could not be reached.");}
  const result=await response.json() as {ok:boolean;result:T};
  if(!response.ok||!result.ok)throw new Error("Telegram could not complete this request.");
  return result.result;
}
export async function sendTelegram(chat:string,text:string,buttons?:unknown) {
  return telegram("sendMessage",{chat_id:chat,text:safeTelegramText(text),link_preview_options:{is_disabled:true},reply_markup:buttons??{inline_keyboard:[[{text:"Open in Rover",url:`${APP_URL}/team`}]]}});
}
/** Registration is app-internal: the shared secret goes directly to Telegram, never to the user or logs. */
export async function registerTelegramWebhook() {
  const secret=process.env["TELEGRAM_WEBHOOK_SECRET"];
  if(!secret)throw new Error("Telegram is inactive.");
  const url="https://project--54bdd14a-6512-4239-a928-f05d3735fcbf-dev.lovable.app/api/public/telegram";
  const check=await fetch(url,{method:"POST",headers:{"Content-Type":"application/json"},body:"{}",redirect:"manual"});
  if(check.status!==401)throw new Error("Telegram setup needs the updated public endpoint first.");
  await telegram("setWebhook",{url,secret_token:secret,allowed_updates:["message","callback_query"]});
}