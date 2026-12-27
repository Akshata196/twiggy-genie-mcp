import type { CartView } from "../../services/cart";

/** One change to the cart, sent as it is to POST /api/cart. */
export interface CartChange {
  dish_id: string;
  name: string; // for the message only
  quantity: number;
  mode: "add" | "set";
  replace_cart?: boolean;
  avoid_allergens?: string[];
  diet?: string;
  budget?: number;
}

/** What every place with an Add button or a stepper needs. */
export interface Shop {
  cart: CartView | null;
  saving: boolean;
  change: (c: CartChange) => void;
}

export const qtyOf = (cart: CartView | null, dishId: string) => cart?.lines.find((l) => l.dish_id === dishId)?.qty ?? 0;
