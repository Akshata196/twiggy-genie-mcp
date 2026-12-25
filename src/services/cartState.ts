import type { GuardProfile } from "../core/guardrails";
import type { Queryable } from "../db/client";
import { rowToProfile, type Profile } from "./profile";

/** What the cart remembers from earlier chat constraints (PLAN 2.4). */
export interface SavedConstraints {
  extra_avoid_allergens: string[];
  diet_override: string | null;
  request_budget: number | null;
  budget_raised: boolean;
}

export const NO_SAVED_CONSTRAINTS: SavedConstraints = { extra_avoid_allergens: [], diet_override: null, request_budget: null, budget_raised: false };

export interface CartState {
  profile: Profile;
  restaurant_id: string | null;
  saved: SavedConstraints;
  lines: { dish_id: string; qty: number }[];
}

/** The profile fields the guardrails look at. */
export function toGuardProfile(p: Profile): GuardProfile {
  return { diet: p.diet, allergens: p.allergens, city: p.city, budget: p.budget, address: p.address };
}

/**
 * Loads the user's profile, cart row and cart lines. With lock:true the cart row is locked until
 * the transaction ends, so two requests for the same user cannot edit the cart at the same time.
 */
export async function loadCartState(db: Queryable, userId: string, lock = false): Promise<CartState | null> {
  if (lock) await db.query("insert into carts(user_id) values ($1) on conflict do nothing", [userId]);
  const user = await db.query("select id, email, name, diet, allergens, city, address, budget, is_eval, is_demo from users where id=$1", [userId]);
  if (!user.rows[0]) return null;
  const cart = await db.query(`select restaurant_id, extra_avoid_allergens, diet_override, request_budget, budget_raised from carts where user_id=$1${lock ? " for update" : ""}`, [userId]);
  const items = await db.query("select dish_id, qty from cart_items where user_id=$1 order by dish_id", [userId]);
  const c = cart.rows[0];
  return {
    profile: rowToProfile(user.rows[0]),
    restaurant_id: c?.restaurant_id ?? null,
    saved: c
      ? { extra_avoid_allergens: c.extra_avoid_allergens ?? [], diet_override: c.diet_override ?? null, request_budget: c.request_budget ?? null, budget_raised: c.budget_raised }
      : { ...NO_SAVED_CONSTRAINTS },
    lines: items.rows.map((r) => ({ dish_id: r.dish_id as string, qty: Number(r.qty) })),
  };
}

/** Any change to the cart, the constraints or the profile makes older previews unusable. */
export async function supersedeConfirmations(db: Queryable, userId: string): Promise<void> {
  await db.query("update confirmations set status='SUPERSEDED' where user_id=$1 and status='ISSUED'", [userId]);
}
