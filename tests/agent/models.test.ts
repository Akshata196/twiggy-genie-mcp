import { describe, it, expect, vi } from "vitest";
import { APICallError, simulateReadableStream } from "ai";
import { MockLanguageModelV4 } from "ai/test";
import { modelChain } from "../../src/agent/models";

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
