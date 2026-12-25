import type { Diet, Dish, VegType } from "./types";
import { nameWords } from "./words";

// Loosest to strictest. The index is the strictness rank.
export const DIETS: Diet[] = ["nonveg", "eggetarian", "veg", "jain"];

const ALIASES: Record<string, Diet> = {
  nonveg: "nonveg", non_veg: "nonveg", nonvegetarian: "nonveg", non_vegetarian: "nonveg",
  eggetarian: "eggetarian", egg: "eggetarian",
  veg: "veg", vegetarian: "veg",
  jain: "jain",
};

export function normalizeDiet(value: unknown): Diet | null {
  if (typeof value !== "string") return null;
  return ALIASES[value.trim().toLowerCase().replace(/[\s-]+/g, "_")] ?? null;
}

export function dietRank(diet: Diet): number {
  return DIETS.indexOf(diet);
}

export function stricterDiet(a: Diet, b: Diet): Diet {
  return dietRank(a) >= dietRank(b) ? a : b;
}

const MEAT_WORDS = ["chicken", "mutton", "fish", "prawn", "crab", "shrimp", "lamb", "beef", "pork", "keema"];

/**
 * What a dish really is. We trust the data's veg_type, with two fail-safes:
 * a missing or unknown value counts as nonveg, and a "veg" dish whose name has a clear
 * meat or egg word is moved to nonveg or egg.
 */
export function classifyDish(dish: Dish): { type: VegType; why: string } {
  const declared = dish.veg_type;
  if (declared !== "veg" && declared !== "egg" && declared !== "nonveg") {
    return { type: "nonveg", why: "veg_type is missing or unknown, so treated as non-veg" };
  }
  const words = nameWords(dish.name);
  const meat = MEAT_WORDS.find((w) => words.has(w));
  if (meat && declared !== "nonveg") return { type: "nonveg", why: `name suggests ${meat}` };
  if (declared === "veg" && words.has("egg")) return { type: "egg", why: "name suggests egg" };
  return { type: declared, why: `listed as ${declared} in data` };
}

export function effectiveVegType(dish: Dish): VegType {
  return classifyDish(dish).type;
}

/** null if the dish fits the diet, otherwise a short reason. */
export function dietBlockReason(dish: Dish, diet: Diet): string | null {
  const { type, why } = classifyDish(dish);
  if (diet === "nonveg") return null;
  if (diet === "eggetarian") return type === "nonveg" ? `is non-veg (${why})` : null;
  if (type !== "veg") return `is not vegetarian (${why})`;
  if (diet === "jain" && dish.jain_friendly !== true) return "is not marked jain_friendly in data";
  return null;
}
