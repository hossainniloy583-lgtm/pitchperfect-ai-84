/**
 * Server-only structured calls through the Lovable AI Gateway Responses API (AI SDK, streamed,
 * stateless). Used by Knowledge; older features keep their existing helper in ai.server.ts.
 */
import { createOpenAI } from "@ai-sdk/openai";
import { APICallError, Output, jsonSchema, streamText, type JSONSchema7 } from "ai";
import { AiError } from "./ai.server";

const GATEWAY_BASE = "https://ai.gateway.lovable.dev/v1";
export const RESPONSES_MODEL = "openai/gpt-6-astra";
const RUN_ID_HEADER = "X-Lovable-AIG-Run-ID";

/** Captures the gateway-issued run id and resends it on follow-up calls in the same request. */
function runIdFetch() {
  let runId: string | undefined;
  return async (input: RequestInfo | URL, init?: RequestInit) => {
    const headers = new Headers(init?.headers);
    if (runId && !headers.has(RUN_ID_HEADER)) headers.set(RUN_ID_HEADER, runId);
    const res = await fetch(input, { ...init, headers });
    runId ??= res.headers.get(RUN_ID_HEADER)?.trim() || undefined;
    return res;
  };
}

/** One streamed Responses call returning a strict-schema object. Maps gateway failures to AiError. */
export async function responsesObject<T>(opts: { instructions: string; user: string; schema: JSONSchema7; signal?: AbortSignal }): Promise<T> {
  const key = process.env["LOVABLE_API_KEY"];
  if (!key) throw new AiError("config", "AI is not configured.");
  const provider = createOpenAI({
    baseURL: GATEWAY_BASE,
    apiKey: key,
    headers: { "Lovable-API-Key": key, "X-Lovable-AIG-SDK": "vercel-ai-sdk" },
    fetch: runIdFetch(),
  });
  let streamError: unknown = null;
  try {
    const result = streamText({
      model: provider.responses(RESPONSES_MODEL),
      instructions: opts.instructions,
      messages: [{ role: "user", content: opts.user }],
      output: Output.object({ schema: jsonSchema<T>(opts.schema) }),
      maxRetries: 0,
      ...(opts.signal ? { abortSignal: opts.signal } : {}),
      onError: ({ error }) => { streamError = error; },
      providerOptions: {
        openai: { forceReasoning: true, reasoningEffort: "low", reasoningSummary: "auto", store: false, include: ["reasoning.encrypted_content"] },
      },
    });
    const output = (await result.output) as T | undefined;
    if (output == null) throw new AiError("empty", "The AI service returned nothing.");
    return output;
  } catch (e) {
    const err = streamError ?? e;
    if (err instanceof AiError) throw err;
    const status = APICallError.isInstance(err) ? err.statusCode : undefined;
    if (status === 402) throw new AiError("credits", "AI credits are exhausted.");
    if (status === 429) throw new AiError("rate_limit", "Too many requests right now.");
    if (status === 403) throw new AiError("denied", "AI access is not available for this workspace right now.");
    console.error("AI responses error", status ?? "", err instanceof Error ? err.message.slice(0, 300) : "");
    throw new AiError("upstream", "The AI service is unavailable.");
  }
}
