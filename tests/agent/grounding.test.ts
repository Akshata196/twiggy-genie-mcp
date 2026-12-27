import { describe, it, expect } from "vitest";
import { addFacts, emptyFacts, ungroundedClaims } from "../../src/agent/grounding";

const facts = addFacts(emptyFacts(), {
  restaurants: [{ id: "R001", name: "Spice Hub", eta_minutes: 32, matching_dishes: [{ dish_id: "D0001", name: "Paneer Tikka", price: 220 }] }],
});
const check = (text: string, user = "") => ungroundedClaims(text, facts, { userText: user, ordered: false });

describe("ungroundedClaims", () => {
  it("accepts text built from tool results", () => {
    expect(check("**Paneer Tikka** from Spice Hub: ₹220, about 32 minutes.")).toEqual([]);
  });
  it.each([
    "Try the Paneer Tikka for ₹180.",
    "It arrives in 25 minutes.",
    "Order confirmed, ID OR-544256",
    "Your order has been placed.",
    "**Choco Lava Dream** is great.",
    "I found a cake from Sweet Treats Cafe.",
    "1 × Gulab Jamun",
    "Reply yes to place it.",
  ])("rejects %j", (text) => expect(check(text)).not.toEqual([]));
  it("lets a denial repeat the user's own words", () => {
    expect(check("I found nothing from Spice House under ₹150.", "order from Spice House under ₹150")).toEqual([]);
  });
});
