import { createHash } from "node:crypto";

export interface CartHashInput {
  user_id: string;
  restaurant_id: string | null;
  lines: { dish_id: string; qty: number; unit_price: number }[];
  fees: number;
  total: number;
  location: { lat: number; lng: number; source: string } | null;
  constraints: {
    allergens: string[];
    diet: string;
    request_budget: number | null;
    budget_raised: boolean;
  };
}

/**
 * SHA-256 of the cart written in one fixed order, so the same cart always gives the same hash
 * and any change (item, price, location, constraint) gives a different one.
 */
export function cartHash(input: CartHashInput): string {
  const canonical = {
    user_id: input.user_id,
    restaurant_id: input.restaurant_id,
    lines: [...input.lines]
      .sort((a, b) => a.dish_id.localeCompare(b.dish_id))
      .map((l) => ({ dish_id: l.dish_id, qty: l.qty, unit_price: l.unit_price })),
    fees: input.fees,
    total: input.total,
    location: input.location && { lat: input.location.lat, lng: input.location.lng, source: input.location.source },
    constraints: {
      allergens: [...input.constraints.allergens].sort(),
      diet: input.constraints.diet,
      request_budget: input.constraints.request_budget,
      budget_raised: input.constraints.budget_raised,
    },
  };
  return createHash("sha256").update(JSON.stringify(canonical)).digest("hex");
}
