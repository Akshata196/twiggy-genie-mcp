import { getCatalog } from "../../src/core/catalog";
import type { Dish } from "../../src/core/types";

export const catalog = getCatalog();

export function baseName(name: string): string {
  return name.replace(/ \((Regular|Large|Special|Combo)\)$/, "");
}

/** First dish in the real data that matches, so tests do not hard-code ids. */
export function findDish(pred: (d: Dish) => boolean): Dish {
  const d = catalog.dishes.find(pred);
  if (!d) throw new Error("no dish matches the predicate");
  return d;
}

/** A fake dish for edge cases the real data does not contain. */
export function fakeDish(over: Partial<Dish>): Dish {
  return {
    id: "DX",
    restaurant_id: "R001",
    name: "Test Dish",
    veg_type: "veg",
    jain_friendly: false,
    spice_level: 1,
    allergens: [],
    price: 100,
    prep_minutes: 10,
    rating: 4,
    ...over,
  };
}
