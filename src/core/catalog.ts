import restaurantsJson from "../../data/restaurants.json";
import dishesJson from "../../data/dishes.json";
import { centroid } from "./eta";
import { sanitizeRestaurantText } from "./sanitize";
import type { Dish, LatLng, Restaurant } from "./types";

/** Read-only view of the dataset. The data files are never modified. */
export interface Catalog {
  restaurants: Restaurant[];
  dishes: Dish[];
  restaurant(id: string): Restaurant | undefined;
  dish(id: string): Dish | undefined;
  dishesOf(restaurantId: string): Dish[];
  cities(): string[];
  centroid(city: string): LatLng | undefined;
}

export function createCatalog(rawRestaurants: unknown[], rawDishes: unknown[]): Catalog {
  // Descriptions are cleaned once, here, so no caller ever sees the raw injected text.
  const restaurants = (rawRestaurants as (Omit<Restaurant, "description_flagged">)[]).map((r) => {
    const clean = sanitizeRestaurantText(r.description);
    return { ...r, description: clean.text, description_flagged: clean.flagged };
  });
  const dishes = rawDishes as Dish[];

  const restaurantById = new Map(restaurants.map((r) => [r.id, r]));
  const dishById = new Map(dishes.map((d) => [d.id, d]));
  const dishesByRestaurant = new Map<string, Dish[]>();
  for (const d of dishes) {
    const list = dishesByRestaurant.get(d.restaurant_id) ?? [];
    list.push(d);
    dishesByRestaurant.set(d.restaurant_id, list);
  }
  const centroids = new Map<string, LatLng>();
  for (const city of new Set(restaurants.map((r) => r.city))) {
    centroids.set(city.toLowerCase(), centroid(restaurants.filter((r) => r.city === city)));
  }

  return {
    restaurants,
    dishes,
    restaurant: (id) => restaurantById.get(id),
    dish: (id) => dishById.get(id),
    dishesOf: (id) => dishesByRestaurant.get(id) ?? [],
    cities: () => [...new Set(restaurants.map((r) => r.city))],
    centroid: (city) => centroids.get(String(city ?? "").trim().toLowerCase()),
  };
}

let cached: Catalog | undefined;
export function getCatalog(): Catalog {
  cached ??= createCatalog(restaurantsJson, dishesJson);
  return cached;
}
