import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

const enquirySchema = z.object({
  name: z
    .string()
    .trim()
    .min(2, "Please tell us your name")
    .max(100, "Name must be under 100 characters"),
  email: z
    .string()
    .trim()
    .email("Please enter a valid email address")
    .max(255, "Email must be under 255 characters"),
  company: z.string().trim().max(120, "Company must be under 120 characters").optional().default(""),
  topic: z.enum(["general", "sales", "support", "partnership"]),
  message: z
    .string()
    .trim()
    .min(10, "Please add a few more details (at least 10 characters)")
    .max(2000, "Message must be under 2000 characters"),
  // Honeypot: real users never fill this. Must be empty.
  website: z.string().max(0).optional().default(""),
});

export type EnquiryInput = z.infer<typeof enquirySchema>;

function backendConfig() {
  const url = process.env["SUPABASE_URL"];
  const key = process.env["SUPABASE_PUBLISHABLE_KEY"];
  if (!url || !key) throw new Error("Missing backend configuration");
  return { url, key };
}

export const submitEnquiry = createServerFn({ method: "POST" })
  .inputValidator((d: unknown) => enquirySchema.parse(d))
  .handler(async ({ data }) => {
    // Honeypot filled — silently drop without erroring to the sender.
    if (data.website) return { ok: true };

    const { getRequest } = await import("@tanstack/react-start/server");
    const { enforceRateLimit, clientIp } = await import("./rate-limit.server");
    const ip = clientIp(getRequest());
    const tooMany = "You've sent several messages recently. Please wait a little before sending another.";
    await enforceRateLimit(`ip:${ip}`, "contact_ip", tooMany);
    await enforceRateLimit(`email:${data.email.toLowerCase()}`, "contact", tooMany);

    const { url, key } = backendConfig();
    const res = await fetch(`${url}/rest/v1/contact_messages`, {
      method: "POST",
      headers: {
        apikey: key,
        "Content-Type": "application/json",
        Prefer: "return=minimal",
      },
      body: JSON.stringify({
        name: data.name,
        email: data.email,
        company: data.company || null,
        topic: data.topic,
        message: data.message,
      }),
    });
    if (!res.ok) {
      console.error("[contact] insert failed:", res.status, await res.text().catch(() => ""));
      throw new Error("Could not send your message right now. Please try again in a moment.");
    }
    return { ok: true };
  });
