import dishesJson from "../../data/dishes.json";
import restaurantsJson from "../../data/restaurants.json";
import { nameImpliedAllergens } from "../../src/core/allergens";
import type { Dish, Restaurant } from "../../src/core/types";
import { check } from "./client";

// Picks real dish ids from the read-only catalog, so no test depends on hand-typed ids.

export const dishes = dishesJson as unknown as Dish[];
export const restaurants = restaurantsJson as unknown as Restaurant[];

const openIds = new Set(restaurants.filter((r) => r.is_open).map((r) => r.id));
export const dishById = new Map(dishes.map((d) => [d.id, d]));

export type Wanted = (d: Dish) => boolean;

export const tagged = (allergen: string): Wanted => (d) => (d.allergens ?? []).includes(allergen);
/** Veg, Jain, no allergen tags and no allergen word in the name: allowed for every profile. */
export const safe: Wanted = (d) => d.veg_type === "veg" && d.jain_friendly && d.allergens?.length === 0 && nameImpliedAllergens(d.name).length === 0;

/** The first dish of an open restaurant that matches. */
export function pick(wanted: Wanted, what: string): Dish {
  const found = dishes.find((d) => openIds.has(d.restaurant_id) && wanted(d));
  check(found, `the dataset has no ${what}`);
  return found;
}

/** One dish per wish, all from the same open restaurant (so DIFFERENT_RESTAURANT cannot hide the rule under test). */
export function sameRestaurant(...wishes: Wanted[]): Dish[] {
  for (const id of openIds) {
    const menu = dishes.filter((d) => d.restaurant_id === id);
    const found = wishes.map((w) => menu.find(w));
    if (found.every(Boolean)) return found as Dish[];
  }
  check(false, "no open restaurant has that mix of dishes");
}
