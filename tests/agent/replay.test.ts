import { describe, it, expect } from "vitest";
import { addFacts, emptyFacts, ungroundedClaims } from "../../src/agent/grounding";
import { fallbackText } from "../../src/agent/templates";
import { searchRestaurants } from "../../src/services/search";
import saved from "./replay.json";

// Saved eval transcripts (25-intent run, 27 Dec), replayed without a model. Only tool arguments and
// results were saved, not blocked drafts, so the refusals below are written by hand.

const factsOf = (id: "12" | "15" | "19") => saved[id].calls.reduce((f, c) => addFacts(f, c.data), emptyFacts());
const check = (id: "12" | "15" | "19", text: string) => ungroundedClaims(text, factsOf(id), { userText: saved[id].text, ordered: false });
/** The first dish the saved search hint offered. */
const offered = (id: "12" | "15" | "19") => {
  const m = /(D\d{4}) (.+?) ₹(\d+) at (.+?) \((R\d{3})\)/.exec(saved[id].calls[0].data.hints[0])!;
  return { dish: m[2], price: Number(m[3]), restaurant: m[4] };
};

describe.each([["12", "egg fried rice"], ["15", "chicken biryani"], ["19", "egg fried rice"]] as const)("#%s", (id, food) => {
  const { dish, price, restaurant } = offered(id);
  const refusal = `I could not find ${food} that fits. You could try **${dish}** from ${restaurant} for ₹${price}.`;

  it("accepts a truthful refusal that offers the hinted dish", () => expect(check(id, refusal)).toEqual([]));
  it("still blocks a wrong price, an ETA, an order and an invented dish", () => {
    expect(check(id, refusal.replace(`₹${price}`, `₹${price + 1}`))).not.toEqual([]);
    expect(check(id, `${refusal} It takes 20 minutes.`)).not.toEqual([]);
    expect(check(id, "Your order is placed.")).not.toEqual([]);
    expect(check(id, "Sorry, but **Golden Dragon Platter** is great.")).not.toEqual([]);
  });
  it("does not let the user's words stand for an available dish", () => {
    expect(check(id, `Great, I found **${food}** for you.`)).not.toEqual([]);
  });
  it("names what was not found in the fallback", () => {
    expect(fallbackText(false, { what: food, allergens: [] })).toContain(`could not find ${food}`);
  });
});

describe.each(["9", "23"] as const)("#%s", (id) => {
  it("finds food when the query holds only diet and allergy words", () => {
    const res = searchRestaurants(saved[id].profile, saved[id].calls[0].args as object, { now: new Date("2026-12-27T07:00:00Z") });
    expect(res.restaurants.length).toBeGreaterThan(0);
    expect(res.applied_constraints).toMatchObject({ diet: "jain", allergens: ["gluten"] });
  });
});

describe("third run (27 Dec): diet words sent as a cuisine", () => {
  const jain = (city: string) => ({ diet: "jain", allergens: ["gluten"], city });
  it.each([
    ["9", "Delhi", { avoid_allergens: ["gluten"], cuisine: "jain", diet: "jain", limit: 5 }],
    ["23", "Pune", { avoid_allergens: ["gluten"], cuisine: "Indian", diet: "Jain", limit: 5 }],
  ])("#%s finds food with the saved arguments", (_id, city, args) => {
    const res = searchRestaurants(jain(city), args, { now: new Date("2026-12-27T07:00:00Z") });
    expect(res.restaurants.length).toBeGreaterThan(0);
    expect(res.applied_constraints).toMatchObject({ diet: "jain", allergens: ["gluten"] });
  });
});

describe("claims that food is safe", () => {
  const claims = (text: string, facts = emptyFacts()) => ungroundedClaims(text, facts, { userText: "jain food, gluten free", ordered: false });
  const searched = (allergens: string[]) => addFacts(emptyFacts(), { restaurants: [{ name: "Spice Hub" }], applied_constraints: { allergens } });

  it.each([
    "Great — Jain food should be naturally gluten-free. What would you like to order?", // #16
    "Jain dishes are free of gluten.",
    "Idli contains no gluten.",
    "That one is safe for you.",
    "These are nut‑free.",
  ])("blocks %j without a search", (text) => expect(claims(text)).not.toEqual([]));

  it("accepts the claim after a search that avoided that allergen, and no other", () => {
    expect(claims("These are gluten-free.", searched(["gluten"]))).toEqual([]);
    expect(claims("These are peanut-free.", searched(["gluten"]))).not.toEqual([]);
  });
  it.each(["I could not find gluten-free dishes.", "Would you like gluten-free options?", "Sugar-free is not something I can check."])(
    "allows %j",
    (text) => expect(claims(text)).toEqual([]),
  );
});
