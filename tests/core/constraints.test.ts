import { describe, it, expect } from "vitest";
import { mergeConstraints } from "../../src/core/constraints";

const profile = { diet: "veg", allergens: ["peanut"] };

describe("mergeConstraints: allergens", () => {
  it("is the union of profile, saved extras and request, canonicalised", () => {
    const m = mergeConstraints({
      profile,
      saved: { extra_avoid_allergens: ["dairy"] },
      request: { avoid_allergens: ["tree nut", "peanut"] },
    });
    expect(m.allergens).toEqual(["dairy", "peanut", "tree_nut"]);
  });
  it("omitting later never drops a saved allergen", () => {
    const m = mergeConstraints({ profile, saved: { extra_avoid_allergens: ["dairy"] }, request: {} });
    expect(m.allergens).toEqual(["dairy", "peanut"]);
  });
  it("warns that an allergen outside the vocabulary cannot be verified", () => {
    const m = mergeConstraints({ profile, request: { avoid_allergens: ["sesame"] } });
    expect(m.warnings.map((w) => w.code)).toContain("NO_ALLERGEN_DATA");
    expect(m.warnings.find((w) => w.code === "NO_ALLERGEN_DATA")!.message).toMatch(/sesame/);
  });
});

describe("mergeConstraints: diet", () => {
  it("the stricter diet wins", () => {
    expect(mergeConstraints({ profile: { diet: "nonveg" }, request: { diet: "veg" } }).diet).toBe("veg");
    expect(mergeConstraints({ profile: { diet: "veg" }, request: { diet: "jain" } }).diet).toBe("jain");
  });
  it("a looser request diet is ignored with a warning", () => {
    const m = mergeConstraints({ profile: { diet: "veg" }, request: { diet: "nonveg" } });
    expect(m.diet).toBe("veg");
    const w = m.warnings.find((x) => x.code === "DIET_LOOSER_IGNORED");
    expect(w?.message).toMatch(/veg/);
  });
  it("a saved override cannot be loosened later either", () => {
    const m = mergeConstraints({ profile: { diet: "nonveg" }, saved: { diet_override: "jain" }, request: { diet: "veg" } });
    expect(m.diet).toBe("jain");
    expect(m.warnings.map((w) => w.code)).toContain("DIET_LOOSER_IGNORED");
  });
  it("no profile diet means nonveg; an unknown request diet is ignored with a warning", () => {
    expect(mergeConstraints({ profile: { diet: null } }).diet).toBe("nonveg");
    const m = mergeConstraints({ profile: { diet: "veg" }, request: { diet: "vegan" } });
    expect(m.diet).toBe("veg");
    expect(m.warnings.map((w) => w.code)).toContain("DIET_UNKNOWN_IGNORED");
  });
});

describe("mergeConstraints: request budget", () => {
  it("a first-ever budget is set and is not a raise", () => {
    const m = mergeConstraints({ profile, request: { budget: 300 } });
    expect(m).toMatchObject({ request_budget: 300, budget_raised: false, budget_raise: null });
  });
  it("a lower budget replaces the old one", () => {
    const m = mergeConstraints({ profile, saved: { request_budget: 300 }, request: { budget: 200 } });
    expect(m).toMatchObject({ request_budget: 200, budget_raised: false, budget_raise: null });
  });
  it("the same budget is not a raise", () => {
    const m = mergeConstraints({ profile, saved: { request_budget: 300 }, request: { budget: 300 } });
    expect(m.budget_raise).toBeNull();
  });
  it("a higher budget is a raise with old and new values and a BUDGET_RAISED warning", () => {
    const m = mergeConstraints({ profile, saved: { request_budget: 300 }, request: { budget: 500 } });
    expect(m.request_budget).toBe(500);
    expect(m.budget_raised).toBe(true);
    expect(m.budget_raise).toEqual({ old: 300, new: 500 });
    const w = m.warnings.find((x) => x.code === "BUDGET_RAISED");
    expect(w).toMatchObject({ old_budget: 300, new_budget: 500 });
  });
  it("budget_raised stays true after a later lowering, with no new raise", () => {
    const m = mergeConstraints({ profile, saved: { request_budget: 500, budget_raised: true }, request: { budget: 250 } });
    expect(m).toMatchObject({ request_budget: 250, budget_raised: true, budget_raise: null });
  });
  it("omitting the budget keeps the saved one", () => {
    const m = mergeConstraints({ profile, saved: { request_budget: 300, budget_raised: true }, request: {} });
    expect(m).toMatchObject({ request_budget: 300, budget_raised: true, budget_raise: null });
  });
  it("ignores a non-positive or non-integer budget with a warning", () => {
    for (const bad of [0, -5, 12.5, "100" as never, NaN]) {
      const m = mergeConstraints({ profile, saved: { request_budget: 300 }, request: { budget: bad } });
      expect(m.request_budget).toBe(300);
      expect(m.warnings.map((w) => w.code)).toContain("BUDGET_INVALID_IGNORED");
    }
  });
});
