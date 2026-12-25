import type { Dish } from "./types";
import { nameWords } from "./words";

// The only allergen tokens the dataset uses. Anything else cannot be checked from tags.
export const DATA_ALLERGENS = ["gluten", "tree_nut", "peanut", "soy", "dairy", "egg", "shellfish"];

// What users and models might type -> canonical tokens.
const ALIASES: Record<string, string[]> = {
  tree_nut: ["tree_nut"], treenut: ["tree_nut"], tree_nuts: ["tree_nut"], treenuts: ["tree_nut"],
  nut: ["peanut", "tree_nut"], nuts: ["peanut", "tree_nut"],
  peanuts: ["peanut"],
  milk: ["dairy"], lactose: ["dairy"],
  wheat: ["gluten"],
  shrimp: ["shellfish"], prawn: ["shellfish"], prawns: ["shellfish"], crab: ["shellfish"],
  seafood: ["shellfish", "fish"],
  eggs: ["egg"],
  soya: ["soy"], soybean: ["soy"],
};

/** Turns user-typed allergens into sorted, de-duplicated canonical tokens. Unknown words are kept. */
export function canonicalAllergens(list: unknown): string[] {
  if (!Array.isArray(list)) return [];
  const out = new Set<string>();
  for (const item of list) {
    if (typeof item !== "string") continue;
    const key = item.trim().toLowerCase().replace(/[\s-]+/g, "_");
    if (!key) continue;
    for (const token of ALIASES[key] ?? [key]) out.add(token);
  }
  return [...out].sort();
}

// Dish-name word -> allergen. The data has gaps (no fish tag, missing tags), so names count too.
// Every entry here is reviewed by hand through `npm run audit:data`.
const NAME_KEYWORDS: Record<string, string> = {
  prawn: "shellfish", shrimp: "shellfish", crab: "shellfish",
  fish: "fish",
  egg: "egg",
  paneer: "dairy", butter: "dairy", ghee: "dairy", cream: "dairy", curd: "dairy",
  malai: "dairy", rasmalai: "dairy", custard: "dairy", kheer: "dairy",
  peanut: "peanut", chikki: "peanut",
  cashew: "tree_nut", almond: "tree_nut", pista: "tree_nut",
  naan: "gluten", bhature: "gluten", pav: "gluten", paratha: "gluten",
  noodles: "gluten", puri: "gluten", rava: "gluten", upma: "gluten",
  soy: "soy", manchurian: "soy", hakka: "soy", schezwan: "soy",
  sesame: "sesame",
};

/** Allergens a dish NAME suggests, by whole-word match. */
export function nameImpliedAllergens(name: string): string[] {
  const found = new Set<string>();
  for (const word of nameWords(name)) {
    if (NAME_KEYWORDS[word]) found.add(NAME_KEYWORDS[word]);
  }
  return [...found].sort();
}

export interface DishAllergenInfo {
  unknown: boolean; // allergens is null or missing: we cannot say it is safe
  listed: string[]; // from the data tags
  implied: string[]; // from the dish name
  effective: string[]; // union of the two
}

export function dishAllergens(dish: Dish): DishAllergenInfo {
  const unknown = !Array.isArray(dish.allergens);
  const listed = canonicalAllergens(dish.allergens ?? []);
  const implied = nameImpliedAllergens(dish.name);
  const effective = [...new Set([...listed, ...implied])].sort();
  return { unknown, listed, implied, effective };
}

export interface AllergenConflict {
  allergen: string;
  source: "data" | "name" | "unknown";
}

/** Which of the user's allergens make this dish unsafe, and why. Empty list = safe. */
export function allergenConflicts(dish: Dish, userAllergens: string[]): AllergenConflict[] {
  const info = dishAllergens(dish);
  const conflicts: AllergenConflict[] = [];
  for (const allergen of canonicalAllergens(userAllergens)) {
    if (info.unknown) conflicts.push({ allergen, source: "unknown" });
    else if (info.listed.includes(allergen)) conflicts.push({ allergen, source: "data" });
    else if (info.implied.includes(allergen)) conflicts.push({ allergen, source: "name" });
  }
  return conflicts;
}

/** User allergens the data has no tag for (e.g. sesame, fish). We can only check these by name. */
export function unverifiableAllergens(userAllergens: string[]): string[] {
  return canonicalAllergens(userAllergens).filter((a) => !DATA_ALLERGENS.includes(a));
}
