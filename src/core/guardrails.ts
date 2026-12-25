import { allergenConflicts } from "./allergens";
import type { Catalog } from "./catalog";
import { DELIVERY_FEE, HIGH_VALUE_LIMIT, MAX_ITEMS_TOTAL, MAX_QTY_PER_LINE, TAX_PERCENT } from "./config";
import { mergeConstraints, type ConstraintInput, type EffectiveConstraints } from "./constraints";
import { dietBlockReason } from "./diet";
import { ERROR_CODES, makeError, type ErrorInfo } from "./errors";
import { etaMinutes, haversineKm } from "./eta";
import { isOpenByHours } from "./hours";
import type { LatLng, Warning } from "./types";

export interface GuardProfile {
  diet?: string | null;
  allergens?: string[] | null;
  city?: string | null;
  budget?: number | null; // profile budget (soft)
  address?: { lat: number; lng: number } | null;
}

/** Only dish id and quantity come from the caller. Prices are always read from the catalog. */
export interface CartLineInput {
  dish_id: string;
  qty: number;
}

export interface CheckOptions {
  saved?: ConstraintInput["saved"];
  request?: ConstraintInput["request"];
  enforceHours?: boolean; // ENFORCE_HOURS, default false
  strictProfileBudget?: boolean; // STRICT_PROFILE_BUDGET, default false
}

export type SecondConfirmReason = "HIGH_VALUE" | "OVER_PROFILE_BUDGET" | "BUDGET_RAISED";

export interface CheckResult {
  ok: boolean;
  violations: ErrorInfo[];
  warnings: Warning[];
  effective: EffectiveConstraints;
  restaurant_id: string | null;
  lines: { dish_id: string; name: string; qty: number; unit_price: number; line_total: number }[];
  subtotal: number;
  fees: number;
  total: number;
  eta_minutes: number | null;
  location: (LatLng & { source: "profile_address" | "city_centroid" }) | null;
  second_confirm_reasons: SecondConfirmReason[];
}

export function computeFees(subtotal: number): number {
  if (subtotal <= 0) return 0;
  return DELIVERY_FEE + Math.round((subtotal * TAX_PERCENT) / 100);
}

/**
 * The one place every cart rule lives. add_to_cart, preview_order and place_order all call it
 * on fresh data, so a careless or hostile caller cannot get past it.
 */
export function checkCart(
  profile: GuardProfile,
  lines: CartLineInput[],
  catalog: Catalog,
  now: Date,
  opts: CheckOptions = {},
): CheckResult {
  const effective = mergeConstraints({
    profile: { diet: profile.diet, allergens: profile.allergens },
    saved: opts.saved,
    request: opts.request,
  });
  const violations: ErrorInfo[] = [];
  const warnings: Warning[] = [...effective.warnings];
  const priced: CheckResult["lines"] = [];
  const restaurantIds = new Set<string>();
  const checkedDishes = new Set<string>();
  let totalQty = 0;

  for (const input of lines) {
    const qty = input.qty;
    const qtyOk = Number.isInteger(qty) && qty >= 1 && qty <= MAX_QTY_PER_LINE;
    if (!qtyOk) {
      violations.push(makeError("QUANTITY_INVALID", `Quantity ${String(qty)} for ${input.dish_id} is not allowed. Use 1 to ${MAX_QTY_PER_LINE}.`, { dish_id: input.dish_id, quantity: qty }));
    }

    const dish = catalog.dish(input.dish_id);
    if (!dish) {
      violations.push(makeError("DISH_NOT_FOUND", `There is no dish with id ${input.dish_id}.`, { dish_id: input.dish_id }));
      continue;
    }
    restaurantIds.add(dish.restaurant_id);
    if (qtyOk) {
      totalQty += qty;
      priced.push({ dish_id: dish.id, name: dish.name, qty, unit_price: dish.price, line_total: dish.price * qty });
    }

    if (checkedDishes.has(dish.id)) continue; // check each dish once even if the line repeats
    checkedDishes.add(dish.id);

    const conflicts = allergenConflicts(dish, effective.allergens);
    if (conflicts.length > 0) {
      const parts = conflicts.map((c) =>
        c.source === "data" ? `${c.allergen} (listed in data)`
        : c.source === "name" ? `${c.allergen} (name suggests ${c.allergen})`
        : `${c.allergen} (no allergen data for this dish)`,
      );
      violations.push(makeError("ALLERGEN_CONFLICT", `Dish ${dish.id} (${dish.name}) is not safe for you: ${parts.join(", ")}.`, { dish_id: dish.id, conflicts }));
    }

    const dietReason = dietBlockReason(dish, effective.diet);
    if (dietReason) {
      violations.push(makeError("DIET_CONFLICT", `Dish ${dish.id} (${dish.name}) ${dietReason}, but your diet is ${effective.diet}.`, { dish_id: dish.id, diet: effective.diet }));
    }
  }

  if (totalQty > MAX_ITEMS_TOTAL) {
    violations.push(makeError("CART_TOO_LARGE", `The cart has ${totalQty} items; the limit is ${MAX_ITEMS_TOTAL}.`, { total_items: totalQty }));
  }

  if (restaurantIds.size > 1) {
    violations.push(makeError("DIFFERENT_RESTAURANT", "The cart has dishes from more than one restaurant.", { restaurant_ids: [...restaurantIds] }));
  }

  for (const rid of restaurantIds) {
    const r = catalog.restaurant(rid);
    if (!r) continue;
    if (!r.is_open) {
      violations.push(makeError("RESTAURANT_CLOSED", `${r.name} (${r.id}) is closed and cannot take orders.`, { restaurant_id: r.id }));
      continue;
    }
    if (isOpenByHours(r.open_hours, now) === false) {
      if (opts.enforceHours) {
        violations.push(makeError("RESTAURANT_CLOSED", `${r.name} (${r.id}) is outside its opening hours (${r.open_hours} IST).`, { restaurant_id: r.id, open_hours: r.open_hours }));
      } else {
        warnings.push({ code: "OUTSIDE_OPEN_HOURS", message: `${r.name} lists its hours as ${r.open_hours} IST, which is not now. It is marked open, so the order can go ahead.`, restaurant_id: r.id });
      }
    }
  }

  const subtotal = priced.reduce((s, l) => s + l.line_total, 0);
  const fees = computeFees(subtotal);
  const total = subtotal + fees;

  // Request budget is hard.
  if (effective.request_budget !== null && total > effective.request_budget) {
    violations.push(makeError("BUDGET_EXCEEDED", `The total ₹${total} is over the budget of ₹${effective.request_budget}.`, { total, budget: effective.request_budget, kind: "request" }));
  }

  // Profile budget is soft unless STRICT_PROFILE_BUDGET is on.
  const reasons: SecondConfirmReason[] = [];
  if (total > HIGH_VALUE_LIMIT) reasons.push("HIGH_VALUE");
  const profileBudget = profile.budget;
  if (typeof profileBudget === "number" && total > profileBudget) {
    if (opts.strictProfileBudget) {
      violations.push(makeError("BUDGET_EXCEEDED", `The total ₹${total} is over your profile budget of ₹${profileBudget}.`, { total, budget: profileBudget, kind: "profile" }));
    } else {
      warnings.push({ code: "OVER_PROFILE_BUDGET", message: `The total ₹${total} is over your profile budget of ₹${profileBudget}.`, total, budget: profileBudget });
      reasons.push("OVER_PROFILE_BUDGET");
    }
  }
  if (effective.budget_raised) reasons.push("BUDGET_RAISED");

  // Location and ETA.
  const addr = profile.address;
  const location: CheckResult["location"] =
    addr && Number.isFinite(addr.lat) && Number.isFinite(addr.lng)
      ? { lat: addr.lat, lng: addr.lng, source: "profile_address" }
      : (() => {
          const c = profile.city ? catalog.centroid(profile.city) : undefined;
          return c ? { ...c, source: "city_centroid" as const } : null;
        })();
  const single = restaurantIds.size === 1 ? catalog.restaurant([...restaurantIds][0]) : undefined;
  let eta_minutes: number | null = null;
  if (single && location && priced.length > 0) {
    const preps = priced.map((l) => catalog.dish(l.dish_id)!.prep_minutes);
    eta_minutes = etaMinutes(preps, haversineKm(location, single));
  }

  return {
    ok: violations.length === 0,
    violations,
    warnings,
    effective,
    restaurant_id: single?.id ?? null,
    lines: priced,
    subtotal,
    fees,
    total,
    eta_minutes,
    location,
    second_confirm_reasons: reasons,
  };
}

// Re-exported so callers can check that every code carries guidance.
export { ERROR_CODES };
