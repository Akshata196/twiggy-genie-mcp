"use client";

import { qtyOf, type CartChange, type Shop } from "./shop";
import { Stepper } from "./Stepper";

/** "Add", or the stepper once the dish is in the cart. */
export function AddControl({ shop, dish, limits }: { shop: Shop; dish: { dish_id: string; name: string }; limits?: Partial<CartChange> }) {
  const { dish_id, name } = dish;
  const qty = qtyOf(shop.cart, dish_id);
  if (qty > 0) return <Stepper name={name} qty={qty} disabled={shop.saving} onSet={(quantity) => shop.change({ dish_id, name, quantity, mode: "set" })} />;
  return <button type="button" disabled={shop.saving} aria-label={`Add ${name}`} onClick={() => shop.change({ ...limits, dish_id, name, quantity: 1, mode: "add" })}>Add</button>;
}
