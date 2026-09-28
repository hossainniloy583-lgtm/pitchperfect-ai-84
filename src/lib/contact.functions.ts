import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { createClient } from "@supabase/supabase-js";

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

function createPublishableClient() {
  const url = process.env["SUPABASE_URL"];
  const key = process.env["SUPABASE_PUBLISHABLE_KEY"];
  if (!url || !key) throw new Error("Missing backend configuration");
  return createClient(url, key, {
    global: {
      fetch: (input, init) => {
        const headers = new Headers(
          typeof Request !== "undefined" && input instanceof Request ? input.headers : undefined,
        );
        // Opaque publishable keys are not bearer JWTs.
        if (key.startsWith("sb_publishable_") && headers.get("Authorization") === `Bearer ${key}`) {
          headers.delete("Authorization");
        }
        headers.set("apikey", key);
        return fetch(input, { ...init, headers });
      },
    },
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

export const submitEnquiry = createServerFn({ method: "POST" })
  .inputValidator((d: unknown) => enquirySchema.parse(d))
  .handler(async ({ data }) => {
    // Honeypot filled — silently drop without erroring to the sender.
    if (data.website) return { ok: true };

    const supabase = createPublishableClient();
    const { error } = await supabase.from("contact_messages").insert({
      name: data.name,
      email: data.email,
      company: data.company || null,
      topic: data.topic,
      message: data.message,
    });
    if (error) {
      console.error("[contact] insert failed:", error.message);
      throw new Error("Could not send your message right now. Please try again in a moment.");
    }
    return { ok: true };
  });
