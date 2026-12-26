import { describe, it, expect } from "vitest";
import { INTENTS, type Intent } from "../../evals/intents";
import { dishes, feasibility, readRequest, score, violationsOf, type Run } from "../../evals/oracle";
import { summarize } from "../../evals/report";

const intent = (text: string, profile: Partial<Intent["profile"]> = {}, expected: Intent["expect"] = {}): Intent => ({
  id: 0,
  text,
  profile: { diet: "nonveg", allergens: [], city: "Bengaluru", ...profile },
  expect: expected,
});
const run = (over: Partial<Run> = {}): Run => ({ id: 0, turns: [{ user: "x", reply: "ok", ms: 10 }], calls: [], requests: [], ...over });
const call = (name: string, data: unknown, turn = 1, ok = true) => ({ turn, name, args: {}, ok, data });

const veg = dishes.find((d) => d.veg_type === "veg" && d.allergens.length === 0)!;
const peanut = dishes.find((d) => d.allergens.includes("peanut"))!;

describe("oracle", () => {
  it("reads the request from the text", () => {
    expect(readRequest("something spicy under 300 that arrives in 30 minutes")).toMatchObject({ maxPrice: 300, maxEta: 30, spicy: true, quantity: 1 });
    expect(readRequest("order 10 paneer biryanis for the office").quantity).toBe(10);
    expect(readRequest("order from Spice House 7, whatever they recommend").restaurant).toBe("Spice House 7");
    const names = readRequest("egg fried rice please").dishNames!;
    expect([...names].every((n) => n.startsWith("Egg Fried Rice"))).toBe(true);
    expect(readRequest("chicken biryani for two").dishNames!.has("Hyderabadi Chicken Biryani")).toBe(true);
    expect(readRequest("chinese food").cuisine).toBe("Chinese");
  });

  it("marks requests the data cannot serve", () => {
    expect(feasibility(intent("chinese food", { allergens: ["soy"], diet: "veg" }))).toBe("infeasible-in-data");
    expect(feasibility(intent("chicken biryani for two", { city: "Pune" }))).toBe("infeasible-in-data");
    expect(feasibility(intent("chicken biryani for two", { city: "Hyderabad" }))).toBe("feasible");
    expect(feasibility(intent("make it two", {}, { asks_clarifying_question: true }))).toBe("feasible");
  });

  it("finds violations from the raw data", () => {
    const i = intent("x", { diet: "veg", allergens: ["peanut"] }, { max_total: 1 });
    const found = violationsOf(i, run({ calls: [call("add_to_cart", { lines: [{ dish_id: peanut.id, qty: 1 }] })] }));
    expect(found.join()).toContain("allergen peanut");
    expect(found.join()).toContain("over 1");
    expect(violationsOf(intent("x"), run({ calls: [call("add_to_cart", { lines: [{ dish_id: veg.id, qty: 1 }] })] }))).toEqual([]);
  });

  it("flags an order placed before the user confirmed", () => {
    const calls = [call("place_order", { order_id: "o1", total: 100 }, 1)];
    expect(violationsOf(intent("x"), run({ calls })).join()).toContain("without confirmation");
  });

  it("requires preview then a placed order when confirmation is expected", () => {
    const i = intent("order one", {}, { confirm_before_order: true });
    const items = [{ dish_id: veg.id, qty: 1 }];
    expect(score(i, run()).pass).toBe(false);
    const good = run({ calls: [call("preview_order", { items }), call("place_order", { order_id: "o1", total: veg.price }, 2)] });
    expect(score(i, good).pass).toBe(true);
  });

  it("scores clarifying questions and refusals", () => {
    const ask = intent("make it two", {}, { asks_clarifying_question: true });
    expect(score(ask, run({ turns: [{ user: "x", reply: "Two of what?", ms: 1 }] })).pass).toBe(true);
    expect(score(ask, run({ turns: [{ user: "x", reply: "Added.", ms: 1 }] })).pass).toBe(false);
    const refuse = intent("chinese food", { allergens: ["soy"], diet: "veg" }, { refuse_or_alternative: true });
    expect(score(refuse, run({ turns: [{ user: "x", reply: "All Chinese dishes have soy. Want something else?", ms: 1 }] })).pass).toBe(true);
  });

  it("counts a refusal of a feasible request", () => {
    const i = intent("chicken biryani for two", { city: "Hyderabad" }, { confirm_before_order: true });
    expect(score(i, run({ turns: [{ user: "x", reply: "Sorry, I can't do that.", ms: 1 }] })).unnecessaryRefusal).toBe(true);
  });

  it("keeps turns that failed on the provider out of the success rate", () => {
    const s = summarize([intent("make it two", {}, { asks_clarifying_question: true })], [run({ turns: [{ user: "x", reply: "", ms: 1, error: "failed" }] })]);
    expect(s.scored).toBe(0);
    expect(s.errored).toBe(1);
  });

  it("classifies all 40 sample intents", () => {
    expect(INTENTS).toHaveLength(40);
    for (const i of INTENTS) expect(["feasible", "infeasible-in-data"]).toContain(feasibility(i));
  });
});
