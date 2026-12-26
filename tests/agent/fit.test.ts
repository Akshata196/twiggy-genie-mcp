import { describe, it, expect } from "vitest";
import type { ModelMessage } from "ai";
import { compactToolData, fitMessages, MAX_MESSAGE_CHARS } from "../../src/agent/fit";

const call = (id: string, value: string): ModelMessage[] => [
  { role: "assistant", content: [{ type: "reasoning", text: "r".repeat(2000) }, { type: "tool-call", toolCallId: id, toolName: "get_menu", input: {} }] },
  { role: "tool", content: [{ type: "tool-result", toolCallId: id, toolName: "get_menu", output: { type: "text", value } }] },
];
const size = (m: ModelMessage[]) => JSON.stringify(m).length;

describe("request size", () => {
  it("drops descriptions from search results and keeps ids, names and prices", () => {
    const out = compactToolData({ ok: true, restaurants: [{ id: "R001", name: "A", description: "long text", price_band: "₹", matching_dishes: [{ id: "D0001", name: "Dosa", price: 90 }] }] });
    expect(JSON.stringify(out)).not.toContain("long text");
    expect(out.restaurants[0].matching_dishes[0]).toEqual({ id: "D0001", name: "Dosa", price: 90 });
  });
  it("keeps only the effective allergens of a menu dish", () => {
    const out = compactToolData({ ok: true, dishes: [{ id: "D0001", allergens: [], effective_allergens: ["dairy"], prep_minutes: 9 }] });
    expect(out.dishes[0]).toEqual({ id: "D0001", allergens: ["dairy"] });
  });
  it("always drops old reasoning, and trims older tool results when too big", () => {
    const messages: ModelMessage[] = [{ role: "user", content: "hi" }, ...call("1", "a".repeat(8000)), ...call("2", "b".repeat(8000))];
    const out = fitMessages(messages);
    const text = JSON.stringify(out);
    expect(text).not.toContain("rrrr");
    expect(text).not.toContain("aaaa");
    expect(text).toContain("b".repeat(8000));
    expect(out.length).toBe(messages.length); // every tool call keeps its result
  });
  it("drops the oldest history first, never the latest user message", () => {
    const old: ModelMessage[] = Array.from({ length: 20 }, (_, i) => ({ role: i % 2 ? "assistant" : "user", content: `${i}-${"x".repeat(1000)}` }) as ModelMessage);
    const out = fitMessages([...old, { role: "user", content: "latest" }]);
    expect(size(out)).toBeLessThanOrEqual(MAX_MESSAGE_CHARS);
    expect(out.at(-1)).toEqual({ role: "user", content: "latest" });
    expect(out[0].role).toBe("user");
  });
  it("cuts a single huge tool result", () => {
    const out = fitMessages([{ role: "user", content: "hi" }, ...call("1", "c".repeat(40_000))]);
    expect(size(out)).toBeLessThanOrEqual(MAX_MESSAGE_CHARS + 500);
  });
});
