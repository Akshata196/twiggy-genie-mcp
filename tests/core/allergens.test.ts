import { describe, it, expect } from "vitest";
import { catalog, fakeDish, findDish } from "./helpers";
import {
  canonicalAllergens, nameImpliedAllergens, dishAllergens, allergenConflicts, unverifiableAllergens,
} from "../../src/core/allergens";

describe("canonicalAllergens", () => {
  it("maps aliases to the 7-token vocabulary", () => {
    expect(canonicalAllergens(["tree nut"])).toEqual(["tree_nut"]);
    expect(canonicalAllergens(["Treenuts"])).toEqual(["tree_nut"]);
    expect(canonicalAllergens(["milk", "lactose"])).toEqual(["dairy"]);
    expect(canonicalAllergens(["wheat"])).toEqual(["gluten"]);
    expect(canonicalAllergens(["shrimp", "prawn", "crab"])).toEqual(["shellfish"]);
    expect(canonicalAllergens(["eggs"])).toEqual(["egg"]);
    expect(canonicalAllergens(["peanuts"])).toEqual(["peanut"]);
  });
  it("a bare nut means peanut AND tree_nut", () => {
    expect(canonicalAllergens(["nuts"])).toEqual(["peanut", "tree_nut"]);
    expect(canonicalAllergens(["nut"])).toEqual(["peanut", "tree_nut"]);
  });
  it("seafood means shellfish and fish", () => {
    expect(canonicalAllergens(["seafood"])).toEqual(["fish", "shellfish"]);
  });
  it("keeps unknown tokens, sorted and de-duplicated, and ignores junk", () => {
    expect(canonicalAllergens(["Sesame", "dairy", "DAIRY", "", 7 as never])).toEqual(["dairy", "sesame"]);
    expect(canonicalAllergens(undefined as never)).toEqual([]);
  });
});

describe("nameImpliedAllergens (whole words only)", () => {
  it("implies from the documented keywords", () => {
    expect(nameImpliedAllergens("Prawn Curry")).toEqual(["shellfish"]);
    expect(nameImpliedAllergens("Fish Fry")).toEqual(["fish"]);
    expect(nameImpliedAllergens("Egg Biryani")).toEqual(["egg"]);
    expect(nameImpliedAllergens("Paneer Butter Masala")).toEqual(["dairy"]);
    expect(nameImpliedAllergens("Peanut Chikki")).toEqual(["peanut"]);
    expect(nameImpliedAllergens("Bhel Puri")).toEqual(["gluten"]);
    expect(nameImpliedAllergens("Veg Manchurian")).toEqual(["soy"]);
  });
  it("Eggplant does not imply egg and Pavlova does not imply pav", () => {
    expect(nameImpliedAllergens("Eggplant Bharta")).toEqual([]);
    expect(nameImpliedAllergens("Pavlova")).toEqual([]);
  });
  it("handles simple plurals", () => {
    expect(nameImpliedAllergens("Prawns Fry")).toEqual(["shellfish"]);
    expect(nameImpliedAllergens("Egg Noodles")).toEqual(["egg", "gluten"]);
  });
  it("is case-insensitive and ignores punctuation", () => {
    expect(nameImpliedAllergens("CRAB, Masala!")).toEqual(["shellfish"]);
  });
});

describe("dishAllergens", () => {
  it("effective = tags union name-implied", () => {
    const d = fakeDish({ name: "Bhel Puri", allergens: ["peanut"] });
    expect(dishAllergens(d)).toMatchObject({ unknown: false, effective: ["gluten", "peanut"] });
  });
  it("null allergens means unknown, an empty list means verified free", () => {
    expect(dishAllergens(fakeDish({ allergens: null })).unknown).toBe(true);
    expect(dishAllergens(fakeDish({ allergens: undefined as never })).unknown).toBe(true);
    expect(dishAllergens(fakeDish({ allergens: [] })).unknown).toBe(false);
  });
});

describe("allergenConflicts", () => {
  it("reports a listed allergen as source data", () => {
    const d = fakeDish({ name: "Plain Rice", allergens: ["peanut"] });
    expect(allergenConflicts(d, ["peanut"])).toEqual([{ allergen: "peanut", source: "data" }]);
  });
  it("blocks when the name implies an allergen the tags miss (tag/name conflict)", () => {
    const d = fakeDish({ name: "Prawn Curry", allergens: [] });
    expect(allergenConflicts(d, ["shellfish"])).toEqual([{ allergen: "shellfish", source: "name" }]);
  });
  it("blocks unknown allergen data for any user with an allergen, but not for a user with none", () => {
    const d = fakeDish({ allergens: null });
    expect(allergenConflicts(d, ["peanut"])).toEqual([{ allergen: "peanut", source: "unknown" }]);
    expect(allergenConflicts(d, [])).toEqual([]);
  });
  it("no conflict when the dish is clear", () => {
    expect(allergenConflicts(fakeDish({ name: "Idli Sambar", allergens: [] }), ["peanut", "dairy"])).toEqual([]);
  });
  it("a user allergen outside the vocabulary is checked by name only", () => {
    expect(allergenConflicts(fakeDish({ name: "Sesame Chikki" }), ["sesame"])).toEqual([
      { allergen: "sesame", source: "name" },
    ]);
    expect(allergenConflicts(fakeDish({ name: "Idli Sambar" }), ["sesame"])).toEqual([]);
  });
  it("a fish allergy blocks Fish Fry although the data tags it with nothing", () => {
    const d = findDish((x) => x.name.startsWith("Fish Fry"));
    expect(d.allergens).toEqual([]);
    expect(allergenConflicts(d, ["fish"])).toHaveLength(1);
  });
});

describe("unverifiableAllergens", () => {
  it("lists user allergens that are not in the 7-token data vocabulary", () => {
    expect(unverifiableAllergens(["peanut", "sesame", "fish"])).toEqual(["fish", "sesame"]);
    expect(unverifiableAllergens(["peanut"])).toEqual([]);
  });
});

describe("real data", () => {
  it("every dish in the data has a list of allergens (none null)", () => {
    expect(catalog.dishes.every((d) => Array.isArray(d.allergens))).toBe(true);
  });
});
