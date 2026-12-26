import { createGoogleGenerativeAI } from "@ai-sdk/google";
import { createGroq } from "@ai-sdk/groq";
import type { LanguageModelV4, LanguageModelV4CallOptions } from "@ai-sdk/provider";

// Free tiers run out, so Genie has a chain of providers: Gemini first, then Groq.
const MAX_WAIT_S = 5; // a longer retry-after is not worth making the user wait for
const sleepMs = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** Seconds to wait before one retry of the same provider, or null to move on. */
function shortRetryAfter(err: any): number | null {
  if (err?.statusCode !== 429) return null;
  const seconds = Number(err.responseHeaders?.["retry-after"]);
  return seconds > 0 && seconds <= MAX_WAIT_S ? seconds : null;
}

/**
 * One model that tries each provider in order. It only moves forward: after a failover the rest of
 * the turn stays on the new provider, because a provider may reject another one's tool-call history.
 * Make one chain per chat turn. Only the start of a reply can fail over; a stream that breaks
 * halfway is reported as an error, since tools may already have run.
 */
export function modelChain(models: LanguageModelV4[], { sleep = sleepMs } = {}): LanguageModelV4 {
  if (models.length === 0) throw new Error("No LLM provider is configured");
  let current = 0;

  async function attempt<T>(call: (m: LanguageModelV4) => PromiseLike<T>): Promise<T> {
    for (let retried = false; ; ) {
      try {
        return await call(models[current]);
      } catch (err: any) {
        if (err?.name === "AbortError") throw err;
        const wait = retried ? null : shortRetryAfter(err);
        if (wait !== null) {
          retried = true;
          await sleep(wait * 1000);
          continue;
        }
        console.error(`model ${models[current].provider} failed:`, err?.statusCode ?? err?.name ?? "unknown"); // never the request
        if (current === models.length - 1) throw err;
        current++;
        retried = false;
      }
    }
  }

  return {
    specificationVersion: "v4",
    provider: "chain",
    modelId: "chain",
    supportedUrls: {},
    doGenerate: (o: LanguageModelV4CallOptions) => attempt((m) => m.doGenerate(o)),
    doStream: (o: LanguageModelV4CallOptions) => attempt((m) => m.doStream(o)),
  };
}

/** The real chain, built from .env. Providers without a key are skipped. */
export function defaultModel(
  env: Record<string, string | undefined> = process.env,
  wrap: (model: LanguageModelV4) => LanguageModelV4 = (m) => m, // the eval counts requests with this
): LanguageModelV4 {
  const models: LanguageModelV4[] = [];
  if (env.GEMINI_API_KEY) models.push(createGoogleGenerativeAI({ apiKey: env.GEMINI_API_KEY })(env.GEMINI_MODEL || "gemini-flash-latest"));
  if (env.GROQ_API_KEY) models.push(createGroq({ apiKey: env.GROQ_API_KEY })(env.GROQ_MODEL || "openai/gpt-oss-120b"));
  return modelChain(models.map(wrap));
}
