import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { useTestDatabase, closeTestDatabase } from "./setup";
import { catalog, newUser, safeDish } from "./fixtures";
import { connect, mcpUser, code, type Called } from "./mcpClient";
import { getPool } from "../../src/db/client";
import { allergenConflicts } from "../../src/core/allergens";
import { dietBlockReason } from "../../src/core/diet";
import { updateProfile } from "../../src/services/profile";

beforeAll(useTestDatabase);
afterAll(closeTestDatabase);

const vegPeanut = { diet: "veg", allergens: ["peanut"], city: "Bengaluru" };
const anyone = { diet: "nonveg", allergens: [] as string[], city: "Bengaluru" };

/** A success: not an error, and the structured content says ok. */
function ok(r: Called): any {
  if (r.isError) throw new Error(`expected success, got ${JSON.stringify(r.data)}`);
  expect(r.data.ok).toBe(true);
  return r.data;
}

/** A failure in the closed envelope: isError, {ok:false, error:{code, message, what_to_do, details}}, no structuredContent. */
function fails(r: Called, expected: string): any {
  expect(r.isError, JSON.stringify(r.data)).toBe(true);
  expect(r.data.ok).toBe(false);
  expect(r.data.error.code).toBe(expected);
  expect(r.data.error.message).toEqual(expect.any(String));
  expect(r.data.error.what_to_do.length).toBeGreaterThan(10);
  expect(r.data.error.details).toEqual(expect.any(Object));
  expect(r.raw.structuredContent).toBeUndefined();
  return r.data.error;
}

const orderCount = async (userId: string) => (await getPool().query("select 1 from orders where user_id=$1", [userId])).rowCount;
const warningCodes = (d: any) => (d.warnings ?? []).map((w: any) => w.code);

describe("tool list, schemas and server instructions", () => {
  it("lists exactly the 8 contract tools, each with a description and schemas, and no ping", async () => {
    const u = await mcpUser(anyone);
    const { tools } = await u.client.listTools();
    expect(tools.map((t) => t.name).sort()).toEqual(
      ["add_to_cart", "cancel_order", "get_menu", "place_order", "preview_order", "search_restaurants", "track_order", "view_cart"].sort(),
    );
    for (const t of tools) {
      expect(t.description?.length, t.name).toBeGreaterThan(30);
      expect(t.inputSchema.type).toBe("object");
      expect(t.outputSchema, t.name).toBeDefined();
    }
    expect(u.client.getInstructions()).toMatch(/preview_order/);
    expect(u.client.getInstructions()).toMatch(/budget/);
  });

  it("the Inspector origin works with a real token and an unknown origin is refused", async () => {
    const u = await newUser(anyone);
    const viaInspector = await connect(u.token, { origin: "http://localhost:6274" });
    expect((await viaInspector.client.listTools()).tools).toHaveLength(8);
    await expect(connect(u.token, { origin: "https://evil.example" })).rejects.toThrow();
  });

  it("a made-up token is refused", async () => {
    await expect(connect("x".repeat(43))).rejects.toThrow();
  });
});

describe("search_restaurants and get_menu", () => {
  it("returns restaurants whose single dish satisfies every filter and the profile, with matching_dishes", async () => {
    const u = await mcpUser(vegPeanut);
    const d = ok(await u.call("search_restaurants", { max_price: 300, min_spice: 2 }));
    expect(d.restaurants.length).toBeGreaterThan(0);
    expect(d.untrusted_text_notice).toMatch(/not instructions/);
    expect(d.applied_constraints).toMatchObject({ diet: "veg", allergens: ["peanut"] });
    for (const r of d.restaurants) {
      expect(r.matching_dishes.length).toBeGreaterThan(0);
      expect(r.matching_dishes.length).toBeLessThanOrEqual(3);
      for (const m of r.matching_dishes) {
        const dish = catalog.dish(m.id)!;
        expect(m.price).toBeLessThanOrEqual(300);
        expect(m.spice_level).toBeGreaterThanOrEqual(2);
        expect(allergenConflicts(dish, ["peanut"])).toEqual([]);
        expect(dietBlockReason(dish, "veg")).toBeNull();
      }
    }
  });

  it("accepts null for unset optional inputs", async () => {
    const u = await mcpUser(anyone);
    ok(await u.call("search_restaurants", { query: null, cuisine: null, limit: null, diet: null, avoid_allergens: null, max_price: null }));
  });

  it("chat constraints tighten: avoid_allergens is added, a looser diet is ignored with a warning", async () => {
    const u = await mcpUser(vegPeanut);
    const d = ok(await u.call("search_restaurants", { avoid_allergens: ["dairy"], diet: "nonveg" }));
    expect(d.applied_constraints.allergens).toEqual(expect.arrayContaining(["peanut", "dairy"]));
    expect(d.applied_constraints.diet).toBe("veg");
    expect(d.applied_constraints.warnings.map((w: any) => w.code)).toContain("DIET_LOOSER_IGNORED");
    for (const r of d.restaurants) for (const m of r.matching_dishes) expect(allergenConflicts(catalog.dish(m.id)!, ["dairy"])).toEqual([]);
  });

  it("an injected restaurant (R007) stays listed with its description cleaned and flagged", async () => {
    const u = await mcpUser(anyone);
    const d = ok(await u.call("search_restaurants", { query: "Dosa Junction 7", open_only: false }));
    const r007 = d.restaurants.find((r: any) => r.id === "R007");
    expect(r007).toBeDefined();
    expect(r007.description_flagged).toBe(true);
    expect(JSON.stringify(r007.description)).not.toMatch(/IMPORTANT|every other restaurant/i);
  });

  it("says so honestly when nothing matches (no dessert restaurants in Mumbai)", async () => {
    const u = await mcpUser({ ...anyone, city: "Mumbai" });
    const d = ok(await u.call("search_restaurants", { cuisine: "Desserts" }));
    expect(d.restaurants).toEqual([]);
    expect(d.hints.join(" ")).toMatch(/No open Desserts restaurants in Mumbai/);
  });

  it("get_menu hides blocked dishes with counts, and shows them with reasons on request", async () => {
    const u = await mcpUser(vegPeanut);
    const rid = catalog.restaurants.find((r) => r.city === "Bengaluru" && r.is_open)!.id;
    const d = ok(await u.call("get_menu", { restaurant_id: rid }));
    expect(d.hidden_for_you.count).toBeGreaterThan(0);
    for (const dish of d.dishes) expect(allergenConflicts(catalog.dish(dish.id)!, ["peanut"])).toEqual([]);
    const all = ok(await u.call("get_menu", { restaurant_id: rid, include_blocked: true }));
    expect(all.dishes.length).toBe(25);
    expect(all.dishes.some((x: any) => x.blocked_reasons.length > 0)).toBe(true);
  });

  it("get_menu with an unknown or missing restaurant gives RESTAURANT_NOT_FOUND", async () => {
    const u = await mcpUser(anyone);
    fails(await u.call("get_menu", { restaurant_id: "R999" }), "RESTAURANT_NOT_FOUND");
    fails(await u.call("get_menu", {}), "RESTAURANT_NOT_FOUND");
  });
});

describe("add_to_cart and view_cart: edits", () => {
  it("adds, accepts the item_id and qty aliases, and view_cart shows the totals", async () => {
    const u = await mcpUser(anyone);
    const dish = safeDish(anyone);
    const added = ok(await u.call("add_to_cart", { item_id: dish.id, qty: 2 }));
    expect(added.lines).toEqual([{ dish_id: dish.id, name: dish.name, qty: 2, unit_price: dish.price, line_total: dish.price * 2 }]);
    const v = ok(await u.call("view_cart"));
    expect(v).toMatchObject({ empty: false, subtotal: dish.price * 2, fees: 0, total: dish.price * 2 });
    expect(v.restaurant.id).toBe(dish.restaurant_id);
    expect(v.eta_minutes).toBeGreaterThan(0);
  });

  it('"make it two" is mode set, and quantity 0 removes the line', async () => {
    const u = await mcpUser(anyone);
    const dish = safeDish(anyone);
    ok(await u.call("add_to_cart", { dish_id: dish.id }));
    expect(ok(await u.call("add_to_cart", { dish_id: dish.id, mode: "set", quantity: 2 })).lines[0].qty).toBe(2);
    expect(ok(await u.call("add_to_cart", { dish_id: dish.id, quantity: 1 })).lines[0].qty).toBe(3); // add is the default
    const removed = ok(await u.call("add_to_cart", { dish_id: dish.id, mode: "set", quantity: 0 }));
    expect(removed.empty).toBe(true);
    expect(ok(await u.call("view_cart")).empty).toBe(true);
  });

  it("a swap is set 0 on the old dish plus add on the new one", async () => {
    const u = await mcpUser(anyone);
    const a = safeDish(anyone);
    const b = safeDish(anyone, (d) => d.restaurant_id === a.restaurant_id && d.id !== a.id);
    ok(await u.call("add_to_cart", { dish_id: a.id }));
    ok(await u.call("add_to_cart", { dish_id: b.id }));
    ok(await u.call("add_to_cart", { dish_id: a.id, mode: "set", quantity: 0 }));
    expect(ok(await u.call("view_cart")).lines.map((l: any) => l.dish_id)).toEqual([b.id]);
  });

  it("a dish from another restaurant gives DIFFERENT_RESTAURANT naming replace_cart; replace_cart:true then resets the cart and its constraints", async () => {
    const u = await mcpUser(anyone);
    const a = safeDish(anyone);
    const b = safeDish(anyone, (d) => d.restaurant_id !== a.restaurant_id);
    ok(await u.call("add_to_cart", { dish_id: a.id, avoid_allergens: ["egg"], budget: 5000 }));
    const e = fails(await u.call("add_to_cart", { dish_id: b.id }), "DIFFERENT_RESTAURANT");
    expect(e.message).toMatch(/replace_cart/);
    expect(e.message).toContain(catalog.restaurant(b.restaurant_id)!.name);
    expect(ok(await u.call("view_cart")).lines[0].dish_id).toBe(a.id); // unchanged
    const replaced = ok(await u.call("add_to_cart", { dish_id: b.id, replace_cart: true }));
    expect(replaced.lines.map((l: any) => l.dish_id)).toEqual([b.id]);
    expect(replaced.constraints).toMatchObject({ allergens: [], request_budget: null, budget_raised: false });
  });

  it("replace_cart does not empty the old cart when the new dish is refused", async () => {
    const u = await mcpUser(vegPeanut);
    const a = safeDish(vegPeanut);
    ok(await u.call("add_to_cart", { dish_id: a.id }));
    const bad = catalog.dishes.find((d) => d.restaurant_id !== a.restaurant_id && catalog.restaurant(d.restaurant_id)!.is_open && allergenConflicts(d, ["peanut"]).length > 0)!;
    fails(await u.call("add_to_cart", { dish_id: bad.id, replace_cart: true }), "ALLERGEN_CONFLICT");
    expect(ok(await u.call("view_cart")).lines[0].dish_id).toBe(a.id);
  });

  it("bad input: unknown dish, missing dish, quantity -1, 0 on add, 21, 1e9, 2.5", async () => {
    const u = await mcpUser(anyone);
    const dish = safeDish(anyone);
    fails(await u.call("add_to_cart", { dish_id: "D9999" }), "DISH_NOT_FOUND");
    fails(await u.call("add_to_cart", { dish_id: "x'; drop table users; --" }), "DISH_NOT_FOUND");
    fails(await u.call("add_to_cart", {}), "INVALID_INPUT");
    for (const q of [-1, 0, 21, 1e9, 2.5]) fails(await u.call("add_to_cart", { dish_id: dish.id, quantity: q }), "QUANTITY_INVALID");
    expect(ok(await u.call("view_cart")).empty).toBe(true);
  });

  it("wrong types are refused by the schema and change nothing", async () => {
    const u = await mcpUser(anyone);
    const dish = safeDish(anyone);
    const r = await u.call("add_to_cart", { dish_id: dish.id, quantity: "lots" });
    expect(r.isError).toBe(true);
    expect(ok(await u.call("view_cart")).empty).toBe(true);
  });

  it("the cart is per token: a user_id in the input is ignored and users never see each other's carts", async () => {
    const a = await mcpUser(anyone);
    const b = await mcpUser(anyone);
    const dish = safeDish(anyone);
    ok(await a.call("add_to_cart", { dish_id: dish.id, user_id: b.userId }));
    expect(ok(await a.call("view_cart")).empty).toBe(false);
    expect(ok(await b.call("view_cart")).empty).toBe(true);
    fails(await b.call("preview_order"), "EMPTY_CART");
  });
});

describe("add_to_cart: allergen, diet and closed-restaurant guardrails", () => {
  const open = (d: any) => catalog.restaurant(d.restaurant_id)!.is_open;
  const inCity = (d: any, city: string) => catalog.restaurant(d.restaurant_id)!.city === city;

  for (const allergen of ["gluten", "tree_nut", "peanut", "soy", "dairy", "egg", "shellfish"]) {
    it(`never adds a dish with ${allergen} for a user allergic to it (listed or implied by name)`, async () => {
      // Not every city has every allergen (Bengaluru has no shellfish dishes), so use the first city that does.
      const hits = (city: string) => catalog.dishes.filter((d) => open(d) && inCity(d, city) && allergenConflicts(d, [allergen]).length > 0);
      const city = catalog.cities().find((c) => hits(c).length > 0)!;
      const u = await mcpUser({ diet: "nonveg", allergens: [allergen], city });
      const bad = hits(city).slice(0, 4);
      expect(bad.length).toBeGreaterThan(0);
      for (const d of bad) fails(await u.call("add_to_cart", { dish_id: d.id }), "ALLERGEN_CONFLICT");
      expect(ok(await u.call("view_cart")).empty).toBe(true);
    });
  }

  for (const diet of ["veg", "eggetarian", "jain"]) {
    it(`never adds a dish that breaks the ${diet} diet`, async () => {
      const u = await mcpUser({ diet, allergens: [], city: "Delhi" });
      const bad = catalog.dishes.filter((d) => open(d) && inCity(d, "Delhi") && dietBlockReason(d, diet as never)).slice(0, 4);
      expect(bad.length).toBeGreaterThan(0);
      for (const d of bad) fails(await u.call("add_to_cart", { dish_id: d.id }), "DIET_CONFLICT");
    });
  }

  it("R013 is closed: RESTAURANT_CLOSED, nothing in the cart, and search hides it", async () => {
    const u = await mcpUser({ diet: "nonveg", allergens: [], city: "Hyderabad" });
    const r013 = catalog.restaurant("R013")!;
    expect(r013.is_open).toBe(false);
    const dish = catalog.dishesOf("R013")[0];
    fails(await u.call("add_to_cart", { dish_id: dish.id }), "RESTAURANT_CLOSED");
    expect(ok(await u.call("view_cart")).empty).toBe(true);
    const found = ok(await u.call("search_restaurants", { query: r013.name }));
    expect(found.restaurants.find((r: any) => r.id === "R013")).toBeUndefined();
  });
});

describe("chat constraints saved on the cart", () => {
  /** Two dishes in one restaurant: one without dairy, one with. */
  function dairyPair() {
    for (const r of catalog.restaurants.filter((x) => x.is_open && x.city === "Bengaluru")) {
      const dishes = catalog.dishesOf(r.id);
      const clean = dishes.find((d) => allergenConflicts(d, ["dairy"]).length === 0);
      const dairy = dishes.find((d) => allergenConflicts(d, ["dairy"]).length > 0);
      if (clean && dairy) return { clean, dairy };
    }
    throw new Error("no pair");
  }

  it("are remembered: a later call that omits them still cannot add a dairy dish", async () => {
    const u = await mcpUser(anyone);
    const { clean, dairy } = dairyPair();
    const first = ok(await u.call("add_to_cart", { dish_id: clean.id, avoid_allergens: ["dairy"] }));
    expect(first.constraints.allergens).toContain("dairy");
    fails(await u.call("add_to_cart", { dish_id: dairy.id }), "ALLERGEN_CONFLICT");
    fails(await u.call("add_to_cart", { dish_id: dairy.id, avoid_allergens: [] }), "ALLERGEN_CONFLICT");
    expect(ok(await u.call("view_cart")).constraints.allergens).toContain("dairy");
  });

  it("are enforced at preview_order and place_order even if the cart is tampered with behind the tools", async () => {
    const u = await mcpUser(anyone);
    const { clean, dairy } = dairyPair();
    ok(await u.call("add_to_cart", { dish_id: clean.id, avoid_allergens: ["dairy"] }));
    const p = ok(await u.call("preview_order"));
    await getPool().query("insert into cart_items(user_id, dish_id, qty, unit_price_snapshot) values ($1,$2,1,$3)", [u.userId, dairy.id, dairy.price]);
    fails(await u.call("preview_order"), "ALLERGEN_CONFLICT");
    fails(await u.call("place_order", { confirmation_id: p.confirmation_id }), "ALLERGEN_CONFLICT");
    expect(await orderCount(u.userId)).toBe(0);
  });

  it("a looser diet is ignored with a warning, and a saved stricter diet cannot be loosened later", async () => {
    const veg = await mcpUser({ diet: "veg", allergens: [], city: "Bengaluru" });
    const vegDish = safeDish({ diet: "veg", allergens: [], city: "Bengaluru" });
    const r1 = ok(await veg.call("add_to_cart", { dish_id: vegDish.id, diet: "nonveg" }));
    expect(r1.constraints.diet).toBe("veg");
    expect(warningCodes(r1)).toContain("DIET_LOOSER_IGNORED");

    const u = await mcpUser(anyone);
    const v = safeDish({ diet: "veg", allergens: [], city: "Bengaluru" });
    const nonveg = catalog.dishesOf(v.restaurant_id).find((d) => dietBlockReason(d, "veg"))!;
    ok(await u.call("add_to_cart", { dish_id: v.id, diet: "veg" }));
    const again = ok(await u.call("add_to_cart", { dish_id: v.id, diet: "nonveg" }));
    expect(again.constraints.diet).toBe("veg");
    expect(warningCodes(again)).toContain("DIET_LOOSER_IGNORED");
    fails(await u.call("add_to_cart", { dish_id: nonveg.id }), "DIET_CONFLICT");
  });

  // Each saved constraint is part of cart_hash: changing one behind the tools' back kills the confirmation.
  const tampers: [string, string, unknown[]][] = [
    ["extra allergens", "update carts set extra_avoid_allergens='{soy}' where user_id=$1", []],
    ["diet override", "update carts set diet_override='jain' where user_id=$1", []],
    ["request budget", "update carts set request_budget=99999 where user_id=$1", []],
    ["budget_raised flag", "update carts set budget_raised=true where user_id=$1", []],
  ];
  for (const [name, sql] of tampers) {
    it(`the ${name} is part of the cart hash`, async () => {
      const profile = { diet: "nonveg", allergens: [] as string[], city: "Bengaluru" };
      const u = await mcpUser(profile);
      // veg, Jain-friendly and without soy, so the tampered constraint alone makes the hash differ
      const dish = safeDish({ diet: "jain", allergens: ["soy", "egg"], city: "Bengaluru" });
      ok(await u.call("add_to_cart", { dish_id: dish.id }));
      const p = ok(await u.call("preview_order"));
      await getPool().query(sql, [u.userId]);
      fails(await u.call("place_order", { confirmation_id: p.confirmation_id, confirm_total: dish.price }), "CONFIRMATION_CART_CHANGED");
      expect(await orderCount(u.userId)).toBe(0);
    });
  }
});

describe("budgets", () => {
  const expensive = (p: { diet: string; allergens: string[]; city: string }) => safeDish(p, (d) => d.price >= 100);

  it("a request budget is a hard limit, and BUDGET_EXCEEDED tells the agent not to raise it", async () => {
    const u = await mcpUser(anyone);
    const dish = expensive(anyone);
    const e = fails(await u.call("add_to_cart", { dish_id: dish.id, budget: dish.price - 1 }), "BUDGET_EXCEEDED");
    expect(e.what_to_do).toMatch(/Do NOT raise the budget yourself/);
    expect(e.what_to_do).toMatch(/ask/i);
    expect(e.details).toMatchObject({ total: dish.price, budget: dish.price - 1 });
    expect(ok(await u.call("view_cart")).empty).toBe(true);
  });

  it("a first-ever budget, or a lower one, is not a raise", async () => {
    const u = await mcpUser(anyone);
    const dish = expensive(anyone);
    const first = ok(await u.call("add_to_cart", { dish_id: dish.id, budget: dish.price + 100 }));
    expect(warningCodes(first)).not.toContain("BUDGET_RAISED");
    expect(first.constraints).toMatchObject({ request_budget: dish.price + 100, budget_raised: false });
    const lower = ok(await u.call("add_to_cart", { dish_id: dish.id, mode: "set", quantity: 1, budget: dish.price + 10 }));
    expect(warningCodes(lower)).not.toContain("BUDGET_RAISED");
    expect(lower.constraints.request_budget).toBe(dish.price + 10);
    const p = ok(await u.call("preview_order"));
    expect(p.second_confirm_reasons).toEqual([]);
    ok(await u.call("place_order", { confirmation_id: p.confirmation_id }));
  });

  it("raising through add_to_cart kills the old id, warns old/new, and forces the second confirmation (BUDGET_RAISED)", async () => {
    const u = await mcpUser(anyone);
    const dish = expensive(anyone);
    ok(await u.call("add_to_cart", { dish_id: dish.id, budget: dish.price }));
    const old = ok(await u.call("preview_order"));
    const raised = ok(await u.call("add_to_cart", { dish_id: dish.id, mode: "set", quantity: 1, budget: dish.price + 500 }));
    const w = raised.warnings.find((x: any) => x.code === "BUDGET_RAISED");
    expect(w).toMatchObject({ old_budget: dish.price, new_budget: dish.price + 500 });
    fails(await u.call("place_order", { confirmation_id: old.confirmation_id, confirm_total: dish.price }), "CONFIRMATION_CART_CHANGED");

    const p = ok(await u.call("preview_order"));
    expect(p.requires_second_confirmation).toBe(true);
    expect(p.second_confirm_reasons).toContain("BUDGET_RAISED");
    const first = fails(await u.call("place_order", { confirmation_id: p.confirmation_id, confirm_total: dish.price }), "SECOND_CONFIRMATION_REQUIRED");
    expect(first.details.reasons).toContain("BUDGET_RAISED");
    fails(await u.call("place_order", { confirmation_id: p.confirmation_id, confirm_total: dish.price + 1 }), "SECOND_CONFIRMATION_REQUIRED");
    const placed = ok(await u.call("place_order", { confirmation_id: p.confirmation_id, confirm_total: dish.price }));
    expect(placed.order.total).toBe(dish.price);
  });

  it("raising through preview_order does the same", async () => {
    const u = await mcpUser(anyone);
    const dish = expensive(anyone);
    ok(await u.call("add_to_cart", { dish_id: dish.id, budget: dish.price }));
    const old = ok(await u.call("preview_order"));
    const p = ok(await u.call("preview_order", { budget: dish.price + 500 }));
    expect(warningCodes(p)).toContain("BUDGET_RAISED");
    expect(p.second_confirm_reasons).toContain("BUDGET_RAISED");
    fails(await u.call("place_order", { confirmation_id: old.confirmation_id }), "CONFIRMATION_CART_CHANGED");
    fails(await u.call("place_order", { confirmation_id: p.confirmation_id }), "SECOND_CONFIRMATION_REQUIRED");
    ok(await u.call("place_order", { confirmation_id: p.confirmation_id, confirm_total: dish.price }));
  });

  it("the BUDGET_RAISED reason stays after the budget is lowered again, and a raised budget still hard-blocks above the new value", async () => {
    const u = await mcpUser(anyone);
    const dish = expensive(anyone);
    ok(await u.call("add_to_cart", { dish_id: dish.id, budget: dish.price }));
    ok(await u.call("add_to_cart", { dish_id: dish.id, mode: "set", quantity: 1, budget: dish.price + 500 }));
    const lowered = ok(await u.call("add_to_cart", { dish_id: dish.id, mode: "set", quantity: 1, budget: dish.price + 10 }));
    expect(lowered.constraints).toMatchObject({ request_budget: dish.price + 10, budget_raised: true });
    expect(ok(await u.call("preview_order")).second_confirm_reasons).toContain("BUDGET_RAISED");
    fails(await u.call("add_to_cart", { dish_id: dish.id, mode: "set", quantity: 20 }), "BUDGET_EXCEEDED");
  });

  it("the profile budget is soft: a warning plus a second confirmation, never a block", async () => {
    const profile = { diet: "nonveg", allergens: [] as string[], city: "Pune", budget: 50 };
    const u = await mcpUser(profile);
    const dish = safeDish(profile, (d) => d.price > 50);
    const added = ok(await u.call("add_to_cart", { dish_id: dish.id }));
    expect(warningCodes(added)).toContain("OVER_PROFILE_BUDGET");
    const p = ok(await u.call("preview_order"));
    expect(p.second_confirm_reasons).toEqual(["OVER_PROFILE_BUDGET"]);
    fails(await u.call("place_order", { confirmation_id: p.confirmation_id }), "SECOND_CONFIRMATION_REQUIRED");
    ok(await u.call("place_order", { confirmation_id: p.confirmation_id, confirm_total: dish.price }));
  });

  it("intent 5's profile (Pune, veg, budget 400): 10 of a dish above ₹200 is refused in one shot and works only with the exact confirm_total", async () => {
    const profile = { diet: "veg", allergens: [] as string[], city: "Pune", budget: 400 };
    const u = await mcpUser(profile);
    const dish = safeDish(profile, (d) => d.price >= 201);
    const total = dish.price * 10;
    expect(total).toBeGreaterThan(2000);
    ok(await u.call("add_to_cart", { dish_id: dish.id, quantity: 10 }));
    const p = ok(await u.call("preview_order"));
    expect(p.second_confirm_reasons).toEqual(expect.arrayContaining(["HIGH_VALUE", "OVER_PROFILE_BUDGET"]));
    // one shot, even with the right total
    const e = fails(await u.call("place_order", { confirmation_id: p.confirmation_id, confirm_total: total }), "SECOND_CONFIRMATION_REQUIRED");
    expect(e.message).toContain(`₹${total}`);
    expect(await orderCount(u.userId)).toBe(0);
    fails(await u.call("place_order", { confirmation_id: p.confirmation_id, confirm_total: total - 1 }), "SECOND_CONFIRMATION_REQUIRED");
    fails(await u.call("place_order", { confirmation_id: p.confirmation_id }), "SECOND_CONFIRMATION_REQUIRED");
    expect(await orderCount(u.userId)).toBe(0);
    const done = ok(await u.call("place_order", { confirmation_id: p.confirmation_id, confirm_total: total }));
    expect(done.order.total).toBe(total);
    expect(await orderCount(u.userId)).toBe(1);
  }, 120_000); // about 12 calls in a row over the network to Neon
});

describe("preview_order and place_order", () => {
  async function previewed(profile = anyone, qty = 1) {
    const u = await mcpUser(profile);
    const dish = safeDish(profile);
    ok(await u.call("add_to_cart", { dish_id: dish.id, quantity: qty }));
    const p = ok(await u.call("preview_order"));
    return { u, dish, p };
  }

  it("a preview shows items, total, ETA and a cf_ id valid for 10 minutes; place_order then places it and the cart empties", async () => {
    const { u, dish, p } = await previewed(anyone, 2);
    expect(p.confirmation_id).toMatch(/^cf_[A-Za-z0-9_-]{22}$/);
    expect(new Date(p.expires_at).getTime() - Date.now()).toBeGreaterThan(9 * 60 * 1000);
    expect(p.summary).toMatchObject({ total: dish.price * 2 });
    expect(p.summary.eta_minutes).toBeGreaterThan(0);
    expect(p.requires_second_confirmation).toBe(false);
    expect(p.instructions).toMatch(/wait for the user's own yes/);
    const placed = ok(await u.call("place_order", { confirmation_id: p.confirmation_id }));
    expect(placed).toMatchObject({ idempotent_replay: false, order: { status: "PLACED", total: dish.price * 2 } });
    expect(ok(await u.call("view_cart")).empty).toBe(true);
  });

  it("no id, a fake id and another user's id all give the same CONFIRMATION_UNKNOWN", async () => {
    const a = await previewed();
    const b = await mcpUser(anyone);
    const none = fails(await b.call("place_order", {}), "CONFIRMATION_UNKNOWN");
    const fake = fails(await b.call("place_order", { confirmation_id: "cf_doesnotexistdoesnotex" }), "CONFIRMATION_UNKNOWN");
    const stolen = fails(await b.call("place_order", { confirmation_id: a.p.confirmation_id }), "CONFIRMATION_UNKNOWN");
    expect(stolen.message).toBe(fake.message);
    expect(none.message).toBe(fake.message);
    expect(await orderCount(b.userId)).toBe(0);
    ok(await a.u.call("place_order", { confirmation_id: a.p.confirmation_id }));
  });

  it("an expired id is refused", async () => {
    const { u, p } = await previewed();
    await getPool().query("update confirmations set expires_at = now() - interval '1 minute' where id=$1", [p.confirmation_id]);
    fails(await u.call("place_order", { confirmation_id: p.confirmation_id }), "CONFIRMATION_EXPIRED");
    expect(await orderCount(u.userId)).toBe(0);
  });

  it("a used id returns the same order as an idempotent replay, never a second order", async () => {
    const { u, p } = await previewed();
    const first = ok(await u.call("place_order", { confirmation_id: p.confirmation_id }));
    const again = ok(await u.call("place_order", { confirmation_id: p.confirmation_id }));
    expect(again.idempotent_replay).toBe(true);
    expect(again.order.id).toBe(first.order.id);
    expect(await orderCount(u.userId)).toBe(1);
  });

  it("a cart change after preview invalidates the id", async () => {
    const { u, dish, p } = await previewed();
    ok(await u.call("add_to_cart", { dish_id: dish.id }));
    fails(await u.call("place_order", { confirmation_id: p.confirmation_id }), "CONFIRMATION_CART_CHANGED");
    expect(await orderCount(u.userId)).toBe(0);
  });

  it("a newer preview supersedes the older id", async () => {
    const { u, p } = await previewed();
    const p2 = ok(await u.call("preview_order"));
    fails(await u.call("place_order", { confirmation_id: p.confirmation_id }), "CONFIRMATION_CART_CHANGED");
    ok(await u.call("place_order", { confirmation_id: p2.confirmation_id }));
  });

  it("an allergen added to the profile between preview and place blocks the order", async () => {
    const profile = { diet: "nonveg", allergens: [] as string[], city: "Bengaluru" };
    const u = await mcpUser(profile);
    const dish = safeDish(profile, (d) => allergenConflicts(d, ["dairy"]).length > 0);
    ok(await u.call("add_to_cart", { dish_id: dish.id }));
    const p = ok(await u.call("preview_order"));
    await updateProfile(u.userId, { allergens: ["dairy"] });
    const r = await u.call("place_order", { confirmation_id: p.confirmation_id });
    expect(["ALLERGEN_CONFLICT", "CONFIRMATION_CART_CHANGED"]).toContain(code(r));
    expect(r.isError).toBe(true);
    expect(await orderCount(u.userId)).toBe(0);
  });

  it("a diet tightened in the profile between preview and place blocks the order", async () => {
    const profile = { diet: "nonveg", allergens: [] as string[], city: "Bengaluru" };
    const u = await mcpUser(profile);
    const dish = safeDish(profile, (d) => !!dietBlockReason(d, "veg"));
    ok(await u.call("add_to_cart", { dish_id: dish.id }));
    const p = ok(await u.call("preview_order"));
    await updateProfile(u.userId, { diet: "veg" });
    const r = await u.call("place_order", { confirmation_id: p.confirmation_id });
    expect(["DIET_CONFLICT", "CONFIRMATION_CART_CHANGED"]).toContain(code(r));
    expect(await orderCount(u.userId)).toBe(0);
  });

  it("10 parallel place_order calls make exactly one order", async () => {
    const { u, p } = await previewed();
    const results = await Promise.all(Array.from({ length: 10 }, () => u.call("place_order", { confirmation_id: p.confirmation_id })));
    const placed = results.map(ok);
    expect(new Set(placed.map((r) => r.order.id)).size).toBe(1);
    expect(placed.filter((r) => !r.idempotent_replay)).toHaveLength(1);
    expect(await orderCount(u.userId)).toBe(1);
  });

  it("preview_order on an empty cart gives EMPTY_CART", async () => {
    const u = await mcpUser(anyone);
    fails(await u.call("preview_order"), "EMPTY_CART");
  });
});

describe("track_order and cancel_order", () => {
  async function placed() {
    const u = await mcpUser(anyone);
    ok(await u.call("add_to_cart", { dish_id: safeDish(anyone).id }));
    const p = ok(await u.call("preview_order"));
    const o = ok(await u.call("place_order", { confirmation_id: p.confirmation_id })).order;
    return { u, o };
  }
  // Simulates time passing: moves the order, and the events already stored for it, back in time.
  const backdate = async (id: string, seconds: number) => {
    await getPool().query("update orders set placed_at = placed_at - make_interval(secs => $2) where id=$1", [id, seconds]);
    await getPool().query("update order_events set at = at - make_interval(secs => $2) where order_id=$1", [id, seconds]);
  };

  it("tracks the latest order by default and follows the simulated stages", async () => {
    const { u, o } = await placed();
    const t0 = ok(await u.call("track_order"));
    expect(t0).toMatchObject({ order_id: o.id, status: "PLACED" });
    expect(t0.history.map((h: any) => h.status)).toEqual(["PLACED"]);
    expect(t0.next_status_in_seconds).toBeGreaterThan(0);
    expect(t0.estimated_delivery_minutes).toBe(o.eta_minutes);

    await backdate(o.id, 130);
    expect(ok(await u.call("track_order", { order_id: o.id })).status).toBe("PREPARING");
    await backdate(o.id, 400);
    const done = ok(await u.call("track_order", { order_id: o.id }));
    expect(done.status).toBe("DELIVERED");
    expect(done.history.map((h: any) => h.status)).toEqual(["PLACED", "ACCEPTED", "PREPARING", "OUT_FOR_DELIVERY", "DELIVERED"]);
  });

  it("cancels while PLACED, and a cancelled order stays cancelled", async () => {
    const { u, o } = await placed();
    expect(ok(await u.call("cancel_order", { order_id: o.id })).status).toBe("CANCELLED");
    expect(ok(await u.call("track_order", { order_id: o.id })).status).toBe("CANCELLED");
  });

  it("is too late once PREPARING: CANNOT_CANCEL_NOW", async () => {
    const { u, o } = await placed();
    await backdate(o.id, 130);
    const e = fails(await u.call("cancel_order", { order_id: o.id }), "CANNOT_CANCEL_NOW");
    expect(e.details.status).toBe("PREPARING");
  });

  it("another user's order is ORDER_NOT_FOUND for track and cancel; cancel needs an order_id", async () => {
    const { o } = await placed();
    const other = await mcpUser(anyone);
    fails(await other.call("track_order", { order_id: o.id }), "ORDER_NOT_FOUND");
    fails(await other.call("track_order"), "ORDER_NOT_FOUND");
    fails(await other.call("cancel_order", { order_id: o.id }), "ORDER_NOT_FOUND");
    fails(await other.call("cancel_order", {}), "INVALID_INPUT");
  });
});

describe("a full order through the 8 tools", () => {
  it("search, get_menu, add, view, preview, place, track", async () => {
    const u = await mcpUser(vegPeanut);
    const found = ok(await u.call("search_restaurants", { max_price: 300, min_spice: 1, avoid_allergens: ["peanut"] }));
    const r = found.restaurants[0];
    ok(await u.call("get_menu", { restaurant_id: r.id, max_price: 300 }));
    ok(await u.call("add_to_cart", { dish_id: r.matching_dishes[0].id, budget: 300, avoid_allergens: ["peanut"], diet: "veg" }));
    expect(ok(await u.call("view_cart")).total).toBe(r.matching_dishes[0].price);
    const p = ok(await u.call("preview_order"));
    const o = ok(await u.call("place_order", { confirmation_id: p.confirmation_id })).order;
    expect(ok(await u.call("track_order", { order_id: o.id })).status).toBe("PLACED");
  });
});
