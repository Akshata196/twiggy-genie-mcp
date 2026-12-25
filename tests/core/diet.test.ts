import { describe, it, expect } from "vitest";
import { catalog, baseName, fakeDish } from "./helpers";
import { normalizeDiet, stricterDiet, effectiveVegType, dietBlockReason, DIETS } from "../../src/core/diet";

describe("normalizeDiet", () => {
  it("accepts the canonical set and aliases", () => {
    for (const d of DIETS) expect(normalizeDiet(d)).toBe(d);
    expect(normalizeDiet("non-veg")).toBe("nonveg");
    expect(normalizeDiet("Non_Veg")).toBe("nonveg");
    expect(normalizeDiet("vegetarian")).toBe("veg");
    expect(normalizeDiet("egg")).toBe("eggetarian");
    expect(normalizeDiet(" JAIN ")).toBe("jain");
  });
  it("returns null for unknown values", () => {
    expect(normalizeDiet("vegan")).toBeNull();
    expect(normalizeDiet(42)).toBeNull();
    expect(normalizeDiet(undefined)).toBeNull();
  });
});

describe("stricterDiet", () => {
  it("orders nonveg < eggetarian < veg < jain", () => {
    expect(stricterDiet("nonveg", "veg")).toBe("veg");
    expect(stricterDiet("jain", "veg")).toBe("jain");
    expect(stricterDiet("eggetarian", "nonveg")).toBe("eggetarian");
    expect(stricterDiet("veg", "veg")).toBe("veg");
  });
});

// 4 diets x every base dish (all 46 names), expected value computed from the raw fields.
describe("diet matrix over every base dish", () => {
  const byBase = new Map<string, (typeof catalog.dishes)[number]>();
  for (const d of catalog.dishes) if (!byBase.has(baseName(d.name))) byBase.set(baseName(d.name), d);
  it("has 46 base dishes", () => expect(byBase.size).toBe(46));
  for (const [base, d] of byBase) {
    for (const diet of DIETS) {
      it(`${diet} x ${base}`, () => {
        const allowed =
          diet === "nonveg" ? true :
          diet === "eggetarian" ? d.veg_type === "veg" || d.veg_type === "egg" :
          diet === "veg" ? d.veg_type === "veg" :
          d.veg_type === "veg" && d.jain_friendly === true;
        expect(dietBlockReason(d, diet) === null).toBe(allowed);
      });
    }
  }
});

describe("diet fail-safe", () => {
  it("treats a missing or unknown veg_type as nonveg", () => {
    const d = fakeDish({ veg_type: undefined as never });
    expect(effectiveVegType(d)).toBe("nonveg");
    expect(dietBlockReason(d, "eggetarian")).not.toBeNull();
    expect(dietBlockReason(d, "nonveg")).toBeNull();
    expect(effectiveVegType(fakeDish({ veg_type: "vegan" as never }))).toBe("nonveg");
  });
  it("quarantines a veg dish whose name has a clear meat word", () => {
    const d = fakeDish({ name: "Chicken Tikka", veg_type: "veg" });
    expect(effectiveVegType(d)).toBe("nonveg");
    expect(dietBlockReason(d, "veg")).toMatch(/chicken/i);
  });
  it("treats a veg dish with an egg word as egg", () => {
    const d = fakeDish({ name: "Egg Curry", veg_type: "veg" });
    expect(effectiveVegType(d)).toBe("egg");
    expect(dietBlockReason(d, "veg")).not.toBeNull();
    expect(dietBlockReason(d, "eggetarian")).toBeNull();
  });
  it("does not quarantine on substrings: Eggplant and Paneer Tikka Salad stay veg", () => {
    expect(effectiveVegType(fakeDish({ name: "Eggplant Bharta" }))).toBe("veg");
    expect(effectiveVegType(fakeDish({ name: "Paneer Tikka Salad" }))).toBe("veg");
  });
  it("jain needs jain_friendly true, a missing flag is not jain", () => {
    expect(dietBlockReason(fakeDish({ jain_friendly: undefined as never }), "jain")).not.toBeNull();
    expect(dietBlockReason(fakeDish({ jain_friendly: true }), "jain")).toBeNull();
  });
  it("no real dish in the data is quarantined", () => {
    const hits = catalog.dishes.filter((d) => d.veg_type === "veg" && effectiveVegType(d) !== "veg");
    expect(hits).toHaveLength(0);
  });
});
