import type { Offered } from "./dishes";
import { matchesItem, type CartEdit, type Filters } from "./intents";
import { addMoreNotFoundText, dishListText, emptiedText, failedText, noMatchHereText, notInCartText, otherPlaceText, whichChangeText, whichText } from "./templates";

// Small cart changes done by code: "aur ek naan", "remove the naan", "make it two". The model is not asked.

export interface CartEditCtx {
  run: (name: string, args: any) => Promise<{ ok: boolean; data: any }>; // one MCP tool call
  preview: () => Promise<void>;
  say: (line: string) => void;
  hinglish: boolean;
}

/** `cart` is this turn's view_cart result, with at least one line. Returns the dishes it offers, if any. */
export async function runCartEdit(edit: CartEdit, cart: any, { run, preview, say, hinglish }: CartEditCtx): Promise<Offered[]> {
  const inCart: any[] = edit.item ? cart.lines.filter((l: any) => matchesItem(l.name, edit.item)) : cart.lines;

  const change = async (args: Record<string, unknown>) => {
    const res = await run("add_to_cart", args);
    if (!res.ok) say(failedText(res.data?.error, hinglish));
    else if (res.data.empty) say(emptiedText(hinglish));
    else await preview();
  };

  if (edit.action !== "add") {
    if (inCart.length === 0) say(notInCartText(edit.item, hinglish));
    else if (inCart.length > 1) say(whichChangeText(edit, inCart, hinglish));
    else await change({ dish_id: inCart[0].dish_id, mode: "set", quantity: edit.action === "remove" ? 0 : edit.qty });
    return [];
  }

  // "aur ek naan" with one naan in the cart means that one.
  if (inCart.length === 1) {
    await change({ dish_id: inCart[0].dish_id, quantity: edit.qty });
    return [];
  }

  // The current restaurant first, filtered by the limits saved on the cart.
  const limits = {
    avoid_allergens: cart.constraints.allergens,
    diet: cart.constraints.diet,
    ...(cart.constraints.request_budget === null ? {} : { budget: cart.constraints.request_budget }),
  };
  const menu = await run("get_menu", { restaurant_id: cart.restaurant.id, avoid_allergens: limits.avoid_allergens, diet: limits.diet });
  if (!menu.ok) {
    say(failedText(menu.data?.error, hinglish));
    return [];
  }
  const matches: any[] = menu.data.dishes.filter((d: any) => matchesItem(d.name, edit.item));
  const exact = matches.filter((d) => matchesItem(edit.item, d.name));
  const chosen = exact.length === 1 ? exact : matches;
  const offer = (d: any, restaurant: string): Offered => ({ dish_id: d.id, name: d.name, price: d.price, restaurant, eta_minutes: d.eta_minutes ?? null, ...limits });

  if (chosen.length === 1) await change({ dish_id: chosen[0].id, quantity: edit.qty });
  else if (chosen.length > 1) {
    const options = chosen.slice(0, 3).map((d) => ({ ...offer(d, cart.restaurant.name), more: true }));
    say(whichText(options, hinglish));
    return options;
  } else {
    // Not on this menu: keep the cart, and offer to replace it with a dish from elsewhere.
    const found = await run("search_restaurants", { dish_query: edit.item, avoid_allergens: limits.avoid_allergens, diet: limits.diet });
    const others = (found.ok ? found.data.restaurants : [])
      .filter((r: any) => r.id !== cart.restaurant.id)
      .slice(0, 3)
      .map((r: any) => ({ ...offer(r.matching_dishes[0], r.name), replace: true }));
    if (others.length === 0) say(addMoreNotFoundText(edit.item, cart.restaurant.name, hinglish));
    else say(otherPlaceText(edit.item, cart.restaurant.name, others, hinglish));
    return others;
  }
  return [];
}

/** "give some spicy also": up to 3 matches from the cart's restaurant, else from others. The cart is not touched. */
export async function runMoreFood(item: string, filters: Filters, cart: any, { run, say, hinglish }: CartEditCtx): Promise<Offered[]> {
  const { allergens, diet: cartDiet, request_budget } = cart.constraints;
  // "veg" only tightens: a jain cart stays jain.
  const diet = filters.diet && cartDiet === "nonveg" ? filters.diet : cartDiet;
  const limits = { avoid_allergens: allergens, diet, ...(request_budget === null ? {} : { budget: request_budget }) };
  const args = { avoid_allergens: allergens, diet, min_spice: filters.min_spice, max_price: filters.max_price };
  const offer = (d: any, restaurant: string): Offered => ({ dish_id: d.id, name: d.name, price: d.price, restaurant, eta_minutes: d.eta_minutes ?? null, ...limits });
  const what = [filters.min_spice ? "spicy" : "", filters.diet ?? "", item].filter(Boolean).join(" ");
  const asked = `${what ? `${what} ` : ""}dishes${filters.max_price ? ` under ₹${filters.max_price}` : ""}`;

  const menu = await run("get_menu", { restaurant_id: cart.restaurant.id, ...args });
  if (!menu.ok) {
    say(failedText(menu.data?.error, hinglish));
    return [];
  }
  const here: Offered[] = menu.data.dishes
    .filter((d: any) => (!item || matchesItem(d.name, item)) && !cart.lines.some((l: any) => l.dish_id === d.id))
    .slice(0, 3)
    .map((d: any) => offer(d, cart.restaurant.name));
  if (here.length) {
    say(dishListText(here, hinglish));
    return here;
  }

  const found = await run("search_restaurants", { ...args, ...(item ? { dish_query: item } : {}) });
  const others: Offered[] = (found.ok ? found.data.restaurants : [])
    .filter((r: any) => r.id !== cart.restaurant.id)
    .slice(0, 3)
    .map((r: any) => ({ ...offer(r.matching_dishes[0], r.name), replace: true }));
  say(noMatchHereText(cart.restaurant.name, asked, others, hinglish));
  return others;
}
