import { createGoogleGenerativeAI } from "@ai-sdk/google";
import { createGroq } from "@ai-sdk/groq";
import type { LanguageModelV4, LanguageModelV4CallOptions } from "@ai-sdk/provider";

// Free tiers run out, so Genie has a chain of models. The order comes from LLM_MODELS.
export const DEFAULT_MODELS = "groq:qwen/qwen3.8-27b,groq:openai/gpt-oss-120b,groq:openai/gpt-oss-20b,google:gemini-flash-latest";
const MAX_RETRY_S = 5; // a longer retry-after is not worth waiting for while another model is free
const sleepMs = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** "provider/model" -> time until which it is skipped. In memory, so each server instance learns its own. */
export type Cooldowns = Map<string, number>;
const sharedCooldowns: Cooldowns = new Map();

export interface ChainOptions {
  sleep?: (ms: number) => Promise<void>;
  now?: () => number;
  cooldowns?: Cooldowns;
  maxWaitS?: number; // longest wait for a cooling model when no other one is left
}

const retryAfter = (err: any) => Number(err?.responseHeaders?.["retry-after"]) || 0;

/** How long to skip a model after this error. A request that was too large or malformed is not its fault. */
function cooldownSeconds(err: any): number {
  if (err?.statusCode === 400 || err?.statusCode === 413) return 0;
  return err?.statusCode === 429 ? retryAfter(err) || 60 : 30;
}

/**
 * One model that tries each model in order, skipping those cooling down. It only moves forward: after
 * a failover the rest of the turn stays on the new model. Make one chain per chat turn. Only the start
 * of a reply can fail over; a stream that breaks halfway is reported as an error, since tools may
 * already have run.
 */
export function modelChain(models: LanguageModelV4[], options: ChainOptions = {}): LanguageModelV4 {
  if (models.length === 0) throw new Error("No LLM provider is configured");
  const { sleep = sleepMs, now = Date.now, cooldowns = new Map<string, number>(), maxWaitS = MAX_RETRY_S } = options;
  const key = (i: number) => `${models[i].provider}/${models[i].modelId}`;
  const waitMs = (i: number) => Math.max(0, (cooldowns.get(key(i)) ?? 0) - now());
  let current = 0;

  async function attempt<T>(call: (m: LanguageModelV4) => PromiseLike<T>): Promise<T> {
    let left = models.map((_, i) => i).filter((i) => i >= current);
    let lastError: unknown;
    while (left.length > 0) {
      // The first free model, or else the one that is free soonest.
      const i = left.find((i) => waitMs(i) === 0) ?? [...left].sort((a, b) => waitMs(a) - waitMs(b))[0];
      const wait = waitMs(i);
      if (wait > 0 && wait <= maxWaitS * 1000) await sleep(wait);
      for (let retried = false; ; retried = true) {
        try {
          const result = await call(models[i]);
          current = i;
          return result;
        } catch (err: any) {
          if (err?.name === "AbortError") throw err;
          const short = err?.statusCode === 429 ? retryAfter(err) : 0;
          if (!retried && short > 0 && short <= MAX_RETRY_S) {
            await sleep(short * 1000);
            continue;
          }
          console.error(`model ${models[i].modelId} failed:`, err?.statusCode ?? err?.name ?? "unknown"); // never the request
          const cool = cooldownSeconds(err);
          if (cool > 0) cooldowns.set(key(i), now() + cool * 1000);
          lastError = err;
          break;
        }
      }
      left = left.filter((other) => other !== i);
    }
    throw lastError;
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

export interface ModelSpec {
  provider: "groq" | "google";
  id: string;
}

export function modelSpecs(env: Record<string, string | undefined>): ModelSpec[] {
  return (env.LLM_MODELS || DEFAULT_MODELS).split(",").map((entry) => {
    const [provider, ...rest] = entry.trim().split(":");
    const id = rest.join(":");
    if ((provider !== "groq" && provider !== "google") || !id) throw new Error(`LLM_MODELS has a bad entry "${entry.trim()}". Use groq:<model> or google:<model>.`);
    return { provider, id };
  });
}

/** Less reasoning means fewer tokens against the free limits. The options differ per model. */
function withReasoning(model: LanguageModelV4): LanguageModelV4 {
  const effort = model.modelId.startsWith("qwen/") ? "none" : model.modelId.startsWith("openai/gpt-oss") ? "low" : null;
  if (!effort) return model;
  const options = (o: LanguageModelV4CallOptions) => ({ ...o, providerOptions: { ...o.providerOptions, groq: { reasoningEffort: effort } } });
  return {
    specificationVersion: "v4",
    provider: model.provider,
    modelId: model.modelId,
    supportedUrls: model.supportedUrls,
    doGenerate: (o) => model.doGenerate(options(o)),
    doStream: (o) => model.doStream(options(o)),
  };
}

/** The real chain, built from .env. Models without a key for their provider are skipped. */
export function defaultModel(
  env: Record<string, string | undefined> = process.env,
  wrap: (model: LanguageModelV4) => LanguageModelV4 = (m) => m, // the eval counts requests with this
  options: ChainOptions = {},
): LanguageModelV4 {
  const models: LanguageModelV4[] = [];
  for (const { provider, id } of modelSpecs(env)) {
    if (provider === "groq" && env.GROQ_API_KEY) models.push(withReasoning(createGroq({ apiKey: env.GROQ_API_KEY })(id)));
    if (provider === "google" && env.GEMINI_API_KEY) models.push(createGoogleGenerativeAI({ apiKey: env.GEMINI_API_KEY })(id));
  }
  return modelChain(models.map(wrap), { cooldowns: sharedCooldowns, ...options });
}
