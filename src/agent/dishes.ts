// Dishes read out of a search_restaurants or get_menu result. No server imports: the browser uses this too.

export interface Dish {
  dish_id: string;
  name: string;
  price: number;
  restaurant: string;
  eta_minutes: number | null;
}

/** What the search was filtered for. Adding one of its dishes must keep the same limits. */
export interface Constraints {
  avoid_allergens?: string[];
  diet?: string;
  budget?: number;
}

export type Offered = Dish & Constraints & {
  replace?: boolean; // from another restaurant: accepting it replaces the cart
  more?: boolean; // add one even if it is already in the cart
};

/** Every dish in the result, one per restaurant first, so three picks are not all from one place. */
export function resultDishes(data: any): Dish[] {
  const dish = (d: any, restaurant: string): Dish => ({ dish_id: d.id, name: d.name, price: d.price, restaurant, eta_minutes: d.eta_minutes ?? null });
  const groups: Dish[][] = (data?.restaurants ?? []).map((r: any) => (r.matching_dishes ?? []).map((d: any) => dish(d, r.name)));
  if (data?.dishes) groups.push(data.dishes.filter((d: any) => !d.blocked_reasons?.length).map((d: any) => dish(d, data.restaurant?.name ?? "")));
  return [...groups.flatMap((g) => g.slice(0, 1)), ...groups.flatMap((g) => g.slice(1))];
}

/** Dishes a search hint offers instead: "D0001 Name ₹220 at Restaurant (R001)". */
export function hintDishes(data: any): Dish[] {
  const text = (data?.hints ?? []).join(" ");
  return [...text.matchAll(/(D\d{4}) (.+?) ₹(\d+) at (.+?) \(R\d{3}\)/g)].map(([, dish_id, name, price, restaurant]) => ({ dish_id, name, price: Number(price), restaurant, eta_minutes: null }));
}

export function constraintsOf(data: any, budget?: unknown): Constraints {
  const applied = data?.applied_constraints;
  return {
    ...(applied?.allergens?.length ? { avoid_allergens: applied.allergens } : {}),
    ...(applied?.diet ? { diet: applied.diet } : {}),
    ...(typeof budget === "number" ? { budget } : {}),
  };
}
