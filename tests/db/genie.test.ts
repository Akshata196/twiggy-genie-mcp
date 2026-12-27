import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { APICallError, simulateReadableStream } from "ai";
import { MockLanguageModelV4 } from "ai/test";
import { handleChat } from "../../src/app/api/chat/handler";
import { handleMcpRequest } from "../../src/mcp/handler";
import { addToCart, viewCart } from "../../src/services/cart";
import { listOrders } from "../../src/services/orders";
import { newUser, safeDish } from "./fixtures";
import { useTestDatabase, closeTestDatabase } from "./setup";

beforeAll(useTestDatabase);
afterAll(closeTestDatabase);

// A fake model: each entry is one LLM step, either a tool call or a final text.
type Step = { tool: string; args?: Record<string, unknown> } | { text: string };
const usage = { inputTokens: { total: 1, noCache: 1, cacheRead: 0, cacheWrite: 0 }, outputTokens: { total: 1, text: 1, reasoning: 0 } };

function fake(steps: Step[]) {
  let i = 0;
  return new MockLanguageModelV4({
    doStream: async () => {
      const step = steps[i++] ?? { text: "ok" };
      const chunks =
        "tool" in step
          ? [
              { type: "tool-call", toolCallId: `c${i}`, toolName: step.tool, input: JSON.stringify(step.args ?? {}) },
              { type: "finish", finishReason: { unified: "tool-calls", raw: undefined }, usage },
            ]
          : [
              { type: "text-start", id: "t" },
              { type: "text-delta", id: "t", delta: step.text },
              { type: "text-end", id: "t" },
              { type: "finish", finishReason: { unified: "stop", raw: undefined }, usage },
            ];
      return { stream: simulateReadableStream({ chunks: chunks as never }) };
    },
  });
}

const mcpFetch = ((url: string | URL, init?: RequestInit) => handleMcpRequest(new Request(url, init))) as typeof fetch;

async function chat(token: string, message: string, model: MockLanguageModelV4, conversationId?: string) {
  const req = new Request("http://localhost:3000/api/chat", {
    method: "POST",
    headers: { authorization: `Bearer ${token}`, "content-type": "application/json", "x-forwarded-for": `t-${Math.random()}` },
    body: JSON.stringify({ message, conversation_id: conversationId }),
  });
  const res = await handleChat(req, { model: () => model, fetch: mcpFetch });
  const body = await res.text();
  const events = res.headers.get("content-type")?.includes("text/event-stream")
    ? body.split("\n\n").filter(Boolean).map((l) => JSON.parse(l.replace(/^data: /, "")))
    : [];
  return {
    status: res.status,
    events,
    id: events.find((e) => e.type === "conversation")?.id as string,
    text: events.filter((e) => e.type === "text").map((e) => e.delta).join(""),
    results: events.filter((e) => e.type === "tool_result"),
    offered: model.doStreamCalls[0]?.tools?.map((t) => t.name) ?? [],
  };
}

const orderCount = async (userId: string) => {
  const r = await listOrders(userId);
  return r.ok ? r.orders.length : -1;
};

async function previewed(over: { budget?: number | null } = {}) {
  const u = await newUser(over);
  const dish = safeDish({ diet: "nonveg", allergens: [], city: "Bengaluru" });
  const turn = await chat(u.token, "add one please", fake([{ tool: "add_to_cart", args: { dish_id: dish.id } }, { tool: "preview_order" }, { text: "Here is your preview. Shall I place it?" }]));
  return { ...u, dish, turn, id: turn.id };
}

const place = (args: Record<string, unknown> = {}) => fake([{ tool: "place_order", args }, { text: "Done." }]);

describe("Genie over /mcp", () => {
  it("streams the tool trace through the real MCP endpoint", async () => {
    const p = await previewed();
    expect(p.turn.results.map((e) => [e.name, e.ok])).toEqual([["add_to_cart", true], ["preview_order", true]]);
    expect(p.turn.text).toContain("Total: ₹");
    expect(p.turn.events.at(-1).type).toBe("done");
    expect(p.turn.offered).not.toContain("place_order");
    expect(p.turn.offered).toContain("search_restaurants");
  });

  it("cannot preview and place in one turn", async () => {
    const u = await newUser();
    const dish = safeDish({ diet: "nonveg", allergens: [], city: "Bengaluru" });
    await chat(u.token, "add one", fake([{ tool: "add_to_cart", args: { dish_id: dish.id } }, { tool: "preview_order" }, { tool: "place_order" }, { text: "x" }]));
    expect(await orderCount(u.userId)).toBe(0);
  });

  it("places on a yes in code, without asking the model, and replies with the real order", async () => {
    const p = await previewed();
    const model = place({ confirmation_id: "cf_fake" });
    const t = await chat(p.token, "yes", model, p.id);
    expect(model.doStreamCalls.length).toBe(0);
    expect(t.results.map((e) => [e.name, e.ok])).toEqual([["place_order", true]]);
    expect(t.text).toContain("Order placed");
    expect(t.text).toContain(t.results[0].data.order.id);
    expect(await orderCount(p.userId)).toBe(1);
  });

  it("replies in Hinglish to a Hinglish yes", async () => {
    const p = await previewed();
    const t = await chat(p.token, "haan kar do", fake([]), p.id);
    expect(t.text).toContain("Order place ho gaya");
    expect(await orderCount(p.userId)).toBe(1);
  });

  it("previews in code when the model adds to the cart and stops", async () => {
    const u = await newUser();
    const dish = safeDish({ diet: "nonveg", allergens: [], city: "Bengaluru" });
    const t = await chat(u.token, "add one please", fake([{ tool: "add_to_cart", args: { dish_id: dish.id } }, { text: "Shall I place it?" }]));
    expect(t.results.map((e) => [e.name, e.ok])).toEqual([["add_to_cart", true], ["preview_order", true]]);
    expect(t.text).toContain(dish.name);
    expect(t.text).toContain('Reply "yes"');
    expect(await orderCount(u.userId)).toBe(0);
    await chat(u.token, "yes", fake([]), t.id);
    expect(await orderCount(u.userId)).toBe(1);
  });

  it("makes the model act when it only announced a search", async () => {
    const u = await newUser();
    const model = fake([{ text: "Let me search." }, { tool: "search_restaurants", args: { query: "Spice House 7" } }, { text: "It does not exist." }]);
    const t = await chat(u.token, "order from Spice House 7", model);
    expect(t.results.map((e) => e.name)).toEqual(["search_restaurants"]);
    expect(model.doStreamCalls[1].toolChoice).toEqual({ type: "required" });
    expect(t.text).toContain("It does not exist.");
  });

  it("does not preview when the change left the cart empty", async () => {
    const p = await previewed();
    const t = await chat(p.token, "remove it", fake([{ tool: "add_to_cart", args: { dish_id: p.dish.id, mode: "set", quantity: 0 } }, { text: "Removed." }]), p.id);
    expect(t.results.map((e) => e.name)).toEqual(["add_to_cart"]);
  });

  it.each(["yes but make it two", "yes, but make it two", "what's the ETA?"])("does not place on %j, and the old preview is locked afterwards", async (message) => {
    const p = await previewed();
    const t = await chat(p.token, message, place(), p.id);
    expect(t.offered).not.toContain("place_order");
    const later = await chat(p.token, "yes", place(), p.id);
    expect(later.offered).not.toContain("place_order");
    expect(await orderCount(p.userId)).toBe(0);
  });

  it("needs a second, separate yes over the profile budget", async () => {
    const p = await previewed({ budget: 1 });
    const first = await chat(p.token, "yes", fake([]), p.id);
    expect(first.results.map((e) => [e.name, e.ok])).toEqual([["place_order", false]]);
    expect(await orderCount(p.userId)).toBe(0);
    const cart = await viewCart(p.userId);
    expect(cart.ok && first.text).toContain(`₹${cart.ok ? cart.total : ""}`);
    await chat(p.token, "yes", place(), p.id);
    expect(await orderCount(p.userId)).toBe(1);
  });

  it("keeps the preview when every provider fails, without leaking the error", async () => {
    const p = await previewed();
    const broken = new MockLanguageModelV4({
      doStream: async () => { throw new APICallError({ message: "secret-detail", url: "http://x", requestBodyValues: {}, statusCode: 429 }); },
    });
    const t = await chat(p.token, "what is in it", broken, p.id);
    expect(t.events.at(-1).type).toBe("error");
    expect(JSON.stringify(t.events)).not.toContain("secret-detail");
    await chat(p.token, "yes", place(), p.id);
    expect(await orderCount(p.userId)).toBe(1);
  });

  it("keeps conversations private to their user and replays history", async () => {
    const p = await previewed();
    const other = await newUser();
    const model = fake([{ text: "hi" }]);
    expect((await chat(other.token, "yes", model, p.id)).status).toBe(404);
    expect(model.doStreamCalls.length).toBe(0);
    const mine = fake([{ text: "hi" }]);
    await chat(p.token, "hello", mine, p.id);
    expect(JSON.stringify(mine.doStreamCalls[0].prompt)).toContain("add one please");
  });

  it("never invents an order: old preview, then a dessert, ok, yes", async () => {
    const p = await previewed(); // the old preview
    const invented = "Gulab Jamun from Sweet Treats Cafe, ₹120, 25 minutes. Reply yes to place it.";
    const model = fake([{ text: invented }, { text: "Order confirmed, ID OR-544256" }]);
    const dessert = await chat(p.token, "I want a dessert", model, p.id);
    expect(model.doStreamCalls[0].toolChoice).toEqual({ type: "required" }); // a new request searches
    expect(model.doStreamCalls[1].toolChoice).toEqual({ type: "required" }); // the retry
    expect(dessert.text).not.toMatch(/Sweet Treats|OR-544256|₹120/);
    expect(dessert.events.filter((e) => e.type === "ungrounded").length).toBe(2);

    // The last reply was not a preview, so "ok" and "yes" go to the model, and are still checked.
    for (const message of ["ok", "yes"]) {
      const again = fake([{ text: "Order confirmed, ID OR-544256" }, { text: "Order confirmed, ID OR-544256" }]);
      const t = await chat(p.token, message, again, p.id);
      expect(again.doStreamCalls.length).toBeGreaterThan(0);
      expect(t.text).not.toContain("OR-544256");
    }
    expect(await orderCount(p.userId)).toBe(0);
  });

  it("says nothing is ready on a yes to a preview that is no longer valid", async () => {
    const p = await previewed();
    await addToCart(p.userId, { dish_id: p.dish.id }); // changed outside the chat
    const model = fake([]);
    const t = await chat(p.token, "yes", model, p.id);
    expect(model.doStreamCalls.length).toBe(0);
    expect(t.text).toContain("nothing ready to order");
    expect(t.text).toContain(p.dish.name); // the real cart
    expect(await orderCount(p.userId)).toBe(0);
  });

  it("passes a yes that answers another question to the model, without place_order", async () => {
    const u = await newUser();
    const asked = await chat(u.token, "hello", fake([{ text: "Should I look for desserts?" }]));
    const model = fake([{ tool: "search_restaurants" }, { text: "Here is what I found." }]);
    const t = await chat(u.token, "yes", model, asked.id);
    expect(t.offered).not.toContain("place_order");
    expect(t.results.map((e) => e.name)).toEqual(["search_restaurants"]);
    expect(t.text).toBe("Here is what I found.");
  });

  it("replaces a Hinglish answer to an English message", async () => {
    const u = await newUser();
    const model = fake([{ text: "Aapke liye kuch nahi hai." }, { text: "What would you like?" }]);
    const t = await chat(u.token, "hello", model);
    expect(t.text).toBe("What would you like?");
    expect(JSON.stringify(model.doStreamCalls[0].prompt)).toContain("Reply in English");
  });

  it("shows the code-built preview, not the model's version of it", async () => {
    const p = await previewed();
    expect(p.turn.text).toContain(p.dish.name);
    expect(p.turn.text).toContain('Reply "yes"');
    expect(p.turn.text).not.toContain("Here is your preview");
  });

  it("refuses bad input and missing tokens before calling a model", async () => {
    const u = await newUser();
    const model = fake([]);
    expect((await chat(u.token, "  ", model)).status).toBe(400);
    expect((await chat("not-a-real-token-at-all-000", "hi", model)).status).toBe(401);
    expect(model.doStreamCalls.length).toBe(0);
  });
});
