import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
export const opaque = () => randomBytes(24).toString("base64url");
export const hash = (value:string) => createHash("sha256").update(value).digest("hex");
export function secureEqual(a:string,b:string) {
  const left=Buffer.from(hash(a)),right=Buffer.from(hash(b));return timingSafeEqual(left,right);
}
export function webhookAuthorized(actual:string|null,expected:string|undefined) { return !!expected && !!actual && secureEqual(actual,expected); }
export function signCallback(row:{id:string;user_id:string;link_id:string;target_id:string|null;target_kind:string;version:number;operation:string;expires_at:string}) {
  const secret=process.env["TELEGRAM_CALLBACK_SECRET"];
  if(!secret)throw new Error("Telegram is inactive.");
  // `confirmed` and `consumed_at` are server-owned mutable flags; the signature binds only the issued token's stable fields.
  return createHmac("sha256",secret).update(JSON.stringify([row.id,row.user_id,row.link_id,row.target_id,row.target_kind,row.version,row.operation,row.expires_at])).digest("hex");
}