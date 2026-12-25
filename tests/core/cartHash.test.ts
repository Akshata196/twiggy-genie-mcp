import { describe, it, expect } from "vitest";
import { cartHash } from "../../src/core/cartHash";

const base = {
  user_id: "u1",
  restaurant_id: "R001",
  lines: [
    { dish_id: "D0002", qty: 1, unit_price: 286 },
    { dish_id: "D0001", qty: 2, unit_price: 343 },
  ],
  fees: 0,
  total: 972,
  location: { lat: 13.04, lng: 77.61, source: "city_centroid" },
  constraints: { allergens: ["peanut", "dairy"], diet: "veg", request_budget: 1000 as number | null, budget_raised: false },
};

describe("cartHash", () => {
  it("is a 64-char hex sha256 and is stable", () => {
    expect(cartHash(base)).toMatch(/^[0-9a-f]{64}$/);
    expect(cartHash(base)).toBe(cartHash(structuredClone(base)));
  });
  it("ignores line order and allergen order", () => {
    const shuffled = { ...base, lines: [...base.lines].reverse(), constraints: { ...base.constraints, allergens: ["dairy", "peanut"] } };
    expect(cartHash(shuffled)).toBe(cartHash(base));
  });
  it("changes when anything that matters changes", () => {
    const h = cartHash(base);
    const variants = [
      { ...base, user_id: "u2" },
      { ...base, restaurant_id: "R002" },
      { ...base, lines: [{ ...base.lines[0], qty: 2 }, base.lines[1]] },
      { ...base, lines: [{ ...base.lines[0], unit_price: 287 }, base.lines[1]] },
      { ...base, lines: [base.lines[0]] },
      { ...base, fees: 10 },
      { ...base, total: 973 },
      { ...base, location: { ...base.location, lat: 13.05 } },
      { ...base, location: { ...base.location, source: "profile_address" } },
      { ...base, constraints: { ...base.constraints, allergens: ["peanut"] } },
      { ...base, constraints: { ...base.constraints, allergens: ["peanut", "dairy", "soy"] } },
      { ...base, constraints: { ...base.constraints, diet: "jain" } },
      { ...base, constraints: { ...base.constraints, request_budget: 900 } },
      { ...base, constraints: { ...base.constraints, request_budget: null } },
      { ...base, constraints: { ...base.constraints, budget_raised: true } },
    ];
    for (const v of variants) expect(cartHash(v)).not.toBe(h);
  });
});
