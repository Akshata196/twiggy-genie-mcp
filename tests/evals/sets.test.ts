import { describe, it, expect } from "vitest";
import { CORE_IDS, INTENTS } from "../../evals/intents";
import { modelsUsed } from "../../evals/report";

describe("25-intent set", () => {
  it("is fixed and covers all 13 scenarios", () => {
    expect(CORE_IDS).toEqual(Array.from({ length: 25 }, (_, i) => i + 1));
    expect(new Set(INTENTS.filter((i) => CORE_IDS.includes(i.id)).map((i) => i.text)).size).toBe(13);
  });
  it("names the models that answered, not the failed ones", () => {
    const r = (model: string, failed = false) => ({ provider: "p", model, failed, inputTokens: 0, outputTokens: 0 });
    expect(modelsUsed([r("qwen/qwen3.8-27b", true), r("openai/gpt-oss-120b"), r("openai/gpt-oss-120b")])).toBe("openai/gpt-oss-120b");
    expect(modelsUsed([r("a", true)])).toBe("none");
  });
});
