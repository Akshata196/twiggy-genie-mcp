import { canonicalAllergens } from "../core/allergens";
import { getCatalog } from "../core/catalog";
import { dietRank, normalizeDiet } from "../core/diet";
import type { ErrorInfo } from "../core/errors";
import { checkCart, type CheckResult } from "../core/guardrails";
import type { Warning } from "../core/types";
import { getPool, withTx, type Queryable } from "../db/client";
import { loadCartState, NO_SAVED_CONSTRAINTS, supersedeConfirmations, toGuardProfile, type CartState, type SavedConstraints } from "./cartState";
import { readSettings } from "./settings";
import { fail, failWith, type Result } from "./types";

// The cart service. Every change runs the whole cart through checkCart (core/guardrails).

export interface CartView {
  empty: boolean;
  restaurant: { id: string; name: string; cuisine: string } | null;
  lines: CheckResult["lines"];
  subtotal: number;
  fees: number;
  total: number;
  eta_minutes: number | null;
  location_used: CheckResult["location"];
  constraints: { allergens: string[]; diet: string; request_budget: number | null; budget_raised: boolean };
  warnings: Warning[];
  violations: ErrorInfo[]; // empty unless the cart no longer passes (for example the profile changed)
  requires_second_confirmation: boolean;
  second_confirm_reasons: string[];
}

export function buildCartView(result: CheckResult): CartView {
  const r = result.restaurant_id ? getCatalog().restaurant(result.restaurant_id) : undefined;
  return {
    empty: result.lines.length === 0,
    restaurant: r ? { id: r.id, name: r.name, cuisine: r.cuisine } : null,
    lines: result.lines,
    subtotal: result.subtotal,
    fees: result.fees,
    total: result.total,
    eta_minutes: result.eta_minutes,
    location_used: result.location,
    constraints: { allergens: result.effective.allergens, diet: result.effective.diet, request_budget: result.effective.request_budget, budget_raised: result.effective.budget_raised },
    warnings: result.warnings,
    violations: result.violations,
    requires_second_confirmation: result.second_confirm_reasons.length > 0,
    second_confirm_reasons: result.second_confirm_reasons,
  };
}

/** The first violation as an error, with the others listed in details. */
export function firstViolation(violations: ErrorInfo[]) {
  const [first, ...rest] = violations;
  return failWith({ ...first, details: { ...first.details, other_violations: rest.map((v) => ({ code: v.code, message: v.message })) } });
}

export async function viewCart(userId: string, now = new Date()): Promise<Result<CartView>> {
  const state = await loadCartState(getPool(), userId);
  if (!state) return fail("UNAUTHORIZED", "This account no longer exists.");
  const result = checkCart(toGuardProfile(state.profile), state.lines.map((l) => ({ dish_id: l.dish_id, qty: l.qty })), getCatalog(), now, { saved: state.saved, ...readSettings() });
  return { ok: true, ...buildCartView(result) };
}

export interface AddToCartInput {
  dish_id: string;
  quantity?: number;
  mode?: "add" | "set";
  replace_cart?: boolean;
  avoid_allergens?: string[];
  diet?: string | null;
  budget?: number | null;
}

/** Writes the cart rows and the saved constraints, and retires any open preview. */
export async function saveCart(db: Queryable, userId: string, lines: CartState["lines"], restaurantId: string | null, saved: SavedConstraints): Promise<void> {
  const catalog = getCatalog();
  await db.query("delete from cart_items where user_id=$1", [userId]);
  if (lines.length > 0) {
    await db.query(
      "insert into cart_items(user_id, dish_id, qty, unit_price_snapshot) select $1, * from unnest($2::text[], $3::int[], $4::int[])",
      [userId, lines.map((l) => l.dish_id), lines.map((l) => l.qty), lines.map((l) => catalog.dish(l.dish_id)!.price)],
    );
  }
  await db.query(
    `update carts set restaurant_id=$2, extra_avoid_allergens=$3, diet_override=$4, request_budget=$5, budget_raised=$6, updated_at=now() where user_id=$1`,
    [userId, restaurantId, saved.extra_avoid_allergens, saved.diet_override, saved.request_budget, saved.budget_raised],
  );
  await supersedeConfirmations(db, userId);
}

export async function addToCart(userId: string, input: AddToCartInput, now = new Date()): Promise<Result<CartView>> {
  const catalog = getCatalog();
  const body = (input ?? {}) as unknown as Record<string, unknown>;

  // 1. Shape of the input.
  if (typeof body.dish_id !== "string" || body.dish_id.trim() === "") return fail("INVALID_INPUT", "dish_id is required and must be text, for example D0001.");
  const mode = body.mode ?? "add";
  if (mode !== "add" && mode !== "set") return fail("INVALID_INPUT", `mode must be "add" or "set", not ${JSON.stringify(mode)}.`);
  if (body.avoid_allergens !== undefined && !Array.isArray(body.avoid_allergens)) return fail("INVALID_INPUT", "avoid_allergens must be a list of text values.");
  if (body.diet != null && typeof body.diet !== "string") return fail("INVALID_INPUT", "diet must be text.");
  const quantity = body.quantity ?? 1;
  const minQty = mode === "set" ? 0 : 1;
  if (typeof quantity !== "number" || !Number.isInteger(quantity) || quantity < minQty || quantity > 20) {
    return fail("QUANTITY_INVALID", `Quantity ${JSON.stringify(quantity)} is not allowed. Use a whole number from ${minQty} to 20.`, { quantity });
  }
  const dish = catalog.dish(body.dish_id.trim());
  if (!dish) return fail("DISH_NOT_FOUND", `There is no dish with id ${body.dish_id}.`, { dish_id: body.dish_id });

  return withTx(async (db) => {
    const state = await loadCartState(db, userId, true);
    if (!state) return fail("UNAUTHORIZED", "This account no longer exists.");

    // 2. replace_cart starts from an empty cart, but only takes effect if the new cart passes.
    const replace = body.replace_cart === true;
    let lines = replace ? [] : state.lines;
    let saved = replace ? { ...NO_SAVED_CONSTRAINTS } : state.saved;
    const currentRestaurant = replace ? null : state.restaurant_id;

    if (currentRestaurant && lines.length > 0 && dish.restaurant_id !== currentRestaurant) {
      const from = catalog.restaurant(currentRestaurant)?.name ?? currentRestaurant;
      const to = catalog.restaurant(dish.restaurant_id)?.name ?? dish.restaurant_id;
      const count = lines.reduce((n, l) => n + l.qty, 0);
      return fail(
        "DIFFERENT_RESTAURANT",
        `Your cart has ${count} item${count === 1 ? "" : "s"} from ${from}, and ${dish.id} is from ${to}. Call add_to_cart again with replace_cart:true to start a new cart at ${to}, or keep the current cart and order from there first.`,
        { cart_restaurant_id: currentRestaurant, dish_restaurant_id: dish.restaurant_id, items_in_cart: count },
      );
    }

    // 3. The new quantity for this dish.
    const existing = lines.find((l) => l.dish_id === dish.id)?.qty ?? 0;
    const newQty = mode === "set" ? quantity : existing + quantity;
    lines = [...lines.filter((l) => l.dish_id !== dish.id), ...(newQty > 0 ? [{ dish_id: dish.id, qty: newQty }] : [])];

    // 4. Every rule, on the whole cart, with the constraints stated now plus the saved ones.
    const result = checkCart(toGuardProfile(state.profile), lines, catalog, now, {
      saved,
      request: { avoid_allergens: body.avoid_allergens as string[] | undefined, diet: body.diet as string | null | undefined, budget: body.budget as number | null | undefined },
      ...readSettings(),
    });
    if (!result.ok) return firstViolation(result.violations);

    // 5. Save. An empty cart forgets its constraints; otherwise the effective ones are remembered.
    if (lines.length === 0) {
      saved = { ...NO_SAVED_CONSTRAINTS };
    } else {
      const profileDiet = normalizeDiet(state.profile.diet) ?? "nonveg";
      saved = {
        extra_avoid_allergens: canonicalAllergens([...saved.extra_avoid_allergens, ...((body.avoid_allergens as string[] | undefined) ?? [])]),
        diet_override: dietRank(result.effective.diet) > dietRank(profileDiet) ? result.effective.diet : null,
        request_budget: result.effective.request_budget,
        budget_raised: result.effective.budget_raised,
      };
    }
    await saveCart(db, userId, lines, lines.length > 0 ? result.restaurant_id : null, saved);
    return { ok: true as const, ...buildCartView(result) };
  });
}

export async function clearCart(userId: string, now = new Date()): Promise<Result<CartView>> {
  return withTx(async (db) => {
    const state = await loadCartState(db, userId, true);
    if (!state) return fail("UNAUTHORIZED", "This account no longer exists.");
    await saveCart(db, userId, [], null, { ...NO_SAVED_CONSTRAINTS });
    const result = checkCart(toGuardProfile(state.profile), [], getCatalog(), now, readSettings());
    return { ok: true as const, ...buildCartView(result) };
  });
}
