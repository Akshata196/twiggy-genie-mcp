import { describe, it, expect, vi } from "vitest";
import { APICallError, simulateReadableStream } from "ai";
import { MockLanguageModelV4 } from "ai/test";
import { defaultModel, modelChain, modelSpecs } from "../../src/agent/models";

const opts = { prompt: [] } as never;
const apiError = (statusCode: number, headers: Record<string, string> = {}) =>
  new APICallError({ message: "x", url: "http://x", requestBodyValues: {}, statusCode, responseHeaders: headers });
const working = () => new MockLanguageModelV4({ doStream: async () => ({ stream: simulateReadableStream({ chunks: [] }) }) });
const failing = (err: Error) => new MockLanguageModelV4({ doStream: async () => { throw err; } });

describe("model chain", () => {
  it("uses the first provider when it works", async () => {
    const a = working(), b = working();
    await modelChain([a, b]).doStream(opts);
    expect([a.doStreamCalls.length, b.doStreamCalls.length]).toEqual([1, 0]);
  });
  it("fails over on 429 without retry-after, and stays on the second provider", async () => {
    const a = failing(apiError(429)), b = working();
    const chain = modelChain([a, b]);
    await chain.doStream(opts);
    await chain.doStream(opts);
    expect([a.doStreamCalls.length, b.doStreamCalls.length]).toEqual([1, 2]);
  });
  it("retries the same provider once after a short retry-after", async () => {
    const sleep = vi.fn(async () => {});
    let n = 0;
    const a = new MockLanguageModelV4({
      doStream: async () => {
        if (n++ === 0) throw apiError(429, { "retry-after": "2" });
        return { stream: simulateReadableStream({ chunks: [] }) };
      },
    });
    const b = working();
    await modelChain([a, b], { sleep }).doStream(opts);
    expect(sleep).toHaveBeenCalledWith(2000);
    expect([a.doStreamCalls.length, b.doStreamCalls.length]).toEqual([2, 0]);
  });
  it("does not wait for a long retry-after, and fails over on 500", async () => {
    const sleep = vi.fn(async () => {});
    await modelChain([failing(apiError(429, { "retry-after": "3600" })), failing(apiError(500)), working()], { sleep }).doStream(opts);
    expect(sleep).not.toHaveBeenCalled();
  });
  it("throws the last error when every provider fails", async () => {
    await expect(modelChain([failing(apiError(429)), failing(apiError(503))]).doStream(opts)).rejects.toMatchObject({ statusCode: 503 });
  });
  it("does not fail over when the request was aborted", async () => {
    const b = working();
    const abort = Object.assign(new Error("stop"), { name: "AbortError" });
    await expect(modelChain([failing(abort), b]).doStream(opts)).rejects.toThrow("stop");
    expect(b.doStreamCalls.length).toBe(0);
  });
});

describe("cooldowns per model", () => {
  const named = (modelId: string, err?: Error) => new MockLanguageModelV4({
    modelId,
    doStream: async () => { if (err) throw err; return { stream: simulateReadableStream({ chunks: [] }) }; },
  });
  it("skips a model in the next turn until its retry-after has passed", async () => {
    const cooldowns = new Map<string, number>();
    let time = 0;
    const a = named("a", apiError(429, { "retry-after": "60" })), b = named("b");
    const turn = () => modelChain([a, b], { cooldowns, now: () => time }).doStream(opts);
    await turn();
    await turn();
    expect(a.doStreamCalls.length).toBe(1);
    time = 61_000;
    await turn();
    expect(a.doStreamCalls.length).toBe(2);
  });
  it("waits for a cooling model only when nothing else is left and the wait is allowed", async () => {
    const sleep = vi.fn(async () => {});
    const a = named("a");
    await modelChain([a], { sleep, cooldowns: new Map([["mock-provider/a", 30_000]]), now: () => 0, maxWaitS: 60 }).doStream(opts);
    expect(sleep).toHaveBeenCalledWith(30_000);
  });
  it("does not cool a model down because one request was too large", async () => {
    const cooldowns = new Map<string, number>();
    await modelChain([named("a", apiError(413)), named("b")], { cooldowns }).doStream(opts);
    expect(cooldowns.size).toBe(0);
  });
});

describe("model order", () => {
  it("defaults to three Groq models and then Gemini", () => {
    expect(modelSpecs({}).map((s) => s.id)).toEqual(["qwen/qwen3.8-27b", "openai/gpt-oss-120b", "openai/gpt-oss-20b", "gemini-flash-latest"]);
  });
  it("can be set with LLM_MODELS, and rejects an unknown provider", () => {
    expect(modelSpecs({ LLM_MODELS: "google:g1, groq:m2" })).toEqual([{ provider: "google", id: "g1" }, { provider: "groq", id: "m2" }]);
    expect(() => modelSpecs({ LLM_MODELS: "openai:x" })).toThrow("LLM_MODELS");
  });
  it("skips providers without a key", () => {
    expect(() => defaultModel({})).toThrow("No LLM provider");
  });
});
