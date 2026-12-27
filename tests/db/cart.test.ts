import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { useTestDatabase, closeTestDatabase } from "./setup";
import { catalog, newUser, safeDish } from "./fixtures";
import { getPool } from "../../src/db/client";
import { addToCart, viewCart, clearCart } from "../../src/services/cart";
import { updateProfile } from "../../src/services/profile";
import { placeOrder, previewOrder } from "../../src/services/orders";

beforeAll(useTestDatabase);
afterAll(closeTestDatabase);

const NOW = new Date("2026-12-25T07:00:00Z");
const vegPeanut = { diet: "veg", allergens: ["peanut"], city: "Bengaluru" };

function must<T extends { ok: boolean }>(r: T): Extract<T, { ok: true }> {
  if (!r.ok) throw new Error(JSON.stringify((r as any).error));
  return r as Extract<T, { ok: true }>;
}
const code = (r: any) => (r.ok ? "OK" : r.error.code);
const openIn = (city: string) => (d: { restaurant_id: string }) => catalog.restaurant(d.restaurant_id)!.city === city && catalog.restaurant(d.restaurant_id)!.is_open;

describe("add_to_cart basics", () => {
  it("adds a safe dish, prices it from the catalog and shows totals and ETA", async () => {
    const u = await newUser(vegPeanut);
    const dish = safeDish(vegPeanut);
    const cart = must(await addToCart(u.userId, { dish_id: dish.id, quantity: 2 }, NOW));
    expect(cart.lines).toEqual([{ dish_id: dish.id, name: dish.name, qty: 2, unit_price: dish.price, line_total: dish.price * 2 }]);
    expect(cart.total).toBe(dish.price * 2);
    expect(cart.restaurant).toMatchObject({ id: dish.restaurant_id });
    expect(cart.eta_minutes).toBeGreaterThan(0);
    expect(cart.location_used).toMatchObject({ source: "city_centroid" });
    const again = must(await viewCart(u.userId, NOW));
    expect(again.total).toBe(cart.total);
  });

  it("blocks an allergen conflict and leaves the cart unchanged", async () => {
    const u = await newUser(vegPeanut);
    const good = safeDish(vegPeanut);
    must(await addToCart(u.userId, { dish_id: good.id }, NOW));
    const bad = catalog.dishes.find((d) => d.restaurant_id === good.restaurant_id && d.veg_type === "veg" && (d.allergens ?? []).includes("peanut"));
    if (!bad) throw new Error("test data: no peanut dish in that restaurant");
    expect(code(await addToCart(u.userId, { dish_id: bad.id }, NOW))).toBe("ALLERGEN_CONFLICT");
    expect((must(await viewCart(u.userId, NOW))).lines.map((l) => l.dish_id)).toEqual([good.id]);
  });

  it("blocks a diet conflict", async () => {
    const u = await newUser({ diet: "jain", allergens: [], city: "Mumbai" });
    const nonveg = catalog.dishes.find((d) => d.veg_type === "nonveg" && openIn("Mumbai")(d))!;
    expect(code(await addToCart(u.userId, { dish_id: nonveg.id }, NOW))).toBe("DIET_CONFLICT");
  });

  it("refuses a closed restaurant (R013)", async () => {
    const u = await newUser({ diet: "nonveg", allergens: [], city: "Hyderabad" });
    expect(catalog.restaurant("R013")!.is_open).toBe(false);
    const res = await addToCart(u.userId, { dish_id: catalog.dishesOf("R013")[0].id }, NOW);
    expect(code(res)).toBe("RESTAURANT_CLOSED");
  });

  it("unknown dish and bad quantities are refused", async () => {
    const u = await newUser(vegPeanut);
    const d = safeDish(vegPeanut);
    expect(code(await addToCart(u.userId, { dish_id: "D9999" }, NOW))).toBe("DISH_NOT_FOUND");
    for (const q of [-1, 0, 1e9, 1.5, 21, Number.NaN, "2" as any]) {
      expect(code(await addToCart(u.userId, { dish_id: d.id, quantity: q }, NOW)), String(q)).toBe("QUANTITY_INVALID");
    }
    expect(code(await addToCart(u.userId, { dish_id: d.id, mode: "weird" as any }, NOW))).toBe("INVALID_INPUT");
    expect(code(await addToCart(u.userId, { dish_id: 42 as any }, NOW))).toBe("INVALID_INPUT");
    expect(must(await viewCart(u.userId, NOW)).empty).toBe(true);
  });

  it("adding past 20 of one dish is refused", async () => {
    const u = await newUser(vegPeanut);
    const d = safeDish(vegPeanut);
    must(await addToCart(u.userId, { dish_id: d.id, quantity: 15 }, NOW));
    expect(code(await addToCart(u.userId, { dish_id: d.id, quantity: 6 }, NOW))).toBe("QUANTITY_INVALID");
  });
});

describe("cart edits through add_to_cart (still 8 tools)", () => {
  it("mode add adds to the line, mode set makes it exact ('make it two'), set 0 removes", async () => {
    const u = await newUser(vegPeanut);
    const d = safeDish(vegPeanut);
    must(await addToCart(u.userId, { dish_id: d.id, quantity: 1 }, NOW));
    expect(must(await addToCart(u.userId, { dish_id: d.id, quantity: 1 }, NOW)).lines[0].qty).toBe(2);
    expect(must(await addToCart(u.userId, { dish_id: d.id, quantity: 5, mode: "set" }, NOW)).lines[0].qty).toBe(5);
    expect(must(await addToCart(u.userId, { dish_id: d.id, quantity: 2, mode: "set" }, NOW)).lines[0].qty).toBe(2);
    const emptied = must(await addToCart(u.userId, { dish_id: d.id, quantity: 0, mode: "set" }, NOW));
    expect(emptied.lines).toEqual([]);
    expect(emptied.restaurant).toBeNull();
  });

  it("set 0 on a dish that is not in the cart is a harmless no-op", async () => {
    const u = await newUser(vegPeanut);
    const r = must(await addToCart(u.userId, { dish_id: safeDish(vegPeanut).id, quantity: 0, mode: "set" }, NOW));
    expect(r.lines).toEqual([]);
  });

  it("swap = set 0 on the old dish plus add of the new one", async () => {
    const u = await newUser(vegPeanut);
    const a = safeDish(vegPeanut);
    const b = safeDish(vegPeanut, (d) => d.restaurant_id === a.restaurant_id && d.id !== a.id);
    must(await addToCart(u.userId, { dish_id: a.id }, NOW));
    must(await addToCart(u.userId, { dish_id: a.id, quantity: 0, mode: "set" }, NOW));
    const cart = must(await addToCart(u.userId, { dish_id: b.id }, NOW));
    expect(cart.lines.map((l) => l.dish_id)).toEqual([b.id]);
  });

  it("another restaurant gives DIFFERENT_RESTAURANT naming both and replace_cart; replace_cart:true starts again", async () => {
    const u = await newUser(vegPeanut);
    const a = safeDish(vegPeanut);
    const b = safeDish(vegPeanut, (d) => d.restaurant_id !== a.restaurant_id);
    must(await addToCart(u.userId, { dish_id: a.id }, NOW));
    const r: any = await addToCart(u.userId, { dish_id: b.id }, NOW);
    expect(r.error.code).toBe("DIFFERENT_RESTAURANT");
    expect(r.error.message).toContain(catalog.restaurant(a.restaurant_id)!.name);
    expect(r.error.message).toContain(catalog.restaurant(b.restaurant_id)!.name);
    expect(r.error.message).toMatch(/replace_cart:true/);
    const ok = must(await addToCart(u.userId, { dish_id: b.id, replace_cart: true }, NOW));
    expect(ok.lines.map((l) => l.dish_id)).toEqual([b.id]);
  });

  it("replace_cart resets the saved chat constraints", async () => {
    const u = await newUser(vegPeanut);
    const a = safeDish(vegPeanut);
    must(await addToCart(u.userId, { dish_id: a.id, avoid_allergens: ["dairy"], budget: 5000 }, NOW));
    const c1 = must(await viewCart(u.userId, NOW));
    expect(c1.constraints.allergens).toContain("dairy");
    expect(c1.constraints.request_budget).toBe(5000);
    const b = safeDish(vegPeanut, (d) => d.restaurant_id !== a.restaurant_id);
    const c2 = must(await addToCart(u.userId, { dish_id: b.id, replace_cart: true }, NOW));
    expect(c2.constraints.allergens).toEqual(["peanut"]);
    expect(c2.constraints.request_budget).toBeNull();
  });

  it("a failed replace_cart leaves the old cart untouched", async () => {
    const u = await newUser(vegPeanut);
    const a = safeDish(vegPeanut);
    must(await addToCart(u.userId, { dish_id: a.id }, NOW));
    const bad = catalog.dishes.find((d) => d.restaurant_id !== a.restaurant_id && openIn("Bengaluru")(d) && (d.allergens ?? []).includes("peanut"))!;
    expect(code(await addToCart(u.userId, { dish_id: bad.id, replace_cart: true }, NOW))).toBe("ALLERGEN_CONFLICT");
    expect(must(await viewCart(u.userId, NOW)).lines.map((l) => l.dish_id)).toEqual([a.id]);
  });

  it("clearCart empties the cart and its saved constraints", async () => {
    const u = await newUser(vegPeanut);
    must(await addToCart(u.userId, { dish_id: safeDish(vegPeanut).id, avoid_allergens: ["soy"] }, NOW));
    const c = must(await clearCart(u.userId));
    expect(c.empty).toBe(true);
    expect(c.constraints.allergens).toEqual(["peanut"]);
  });
});

describe("constraints stated in chat are saved on the cart and only tighten", () => {
  it("avoid_allergens given once still applies when a later call omits it", async () => {
    const base = { diet: "nonveg", allergens: [] as string[], city: "Bengaluru" };
    const u = await newUser(base);
    const dairy = catalog.dishes.find((d) => (d.allergens ?? []).includes("dairy") && openIn("Bengaluru")(d))!;
    const safe = safeDish(base, (d) => d.restaurant_id === dairy.restaurant_id && !(d.allergens ?? []).includes("dairy") && !/paneer|butter|ghee|cream|curd|malai|custard|kheer/i.test(d.name));
    must(await addToCart(u.userId, { dish_id: safe.id, avoid_allergens: ["dairy"] }, NOW));
    expect(code(await addToCart(u.userId, { dish_id: dairy.id }, NOW))).toBe("ALLERGEN_CONFLICT");
  });

  it("a looser diet is ignored with a warning and a stricter one sticks", async () => {
    const u = await newUser(vegPeanut);
    const d = safeDish({ ...vegPeanut, diet: "jain" }); // safe for jain, so tightening to jain later is allowed
    const r = must(await addToCart(u.userId, { dish_id: d.id, diet: "nonveg" }, NOW));
    expect(r.constraints.diet).toBe("veg");
    expect(r.warnings.map((w) => w.code)).toContain("DIET_LOOSER_IGNORED");
    const jainDish = safeDish({ ...vegPeanut, diet: "jain" }, (x) => x.restaurant_id === d.restaurant_id);
    expect(must(await addToCart(u.userId, { dish_id: jainDish.id, diet: "jain" }, NOW)).constraints.diet).toBe("jain");
    expect(must(await viewCart(u.userId, NOW)).constraints.diet).toBe("jain");
  });

  it("tightening that conflicts with a dish already in the cart is refused", async () => {
    const u = await newUser({ diet: "nonveg", allergens: [], city: "Bengaluru" });
    const dairy = catalog.dishes.find((d) => (d.allergens ?? []).includes("dairy") && openIn("Bengaluru")(d))!;
    must(await addToCart(u.userId, { dish_id: dairy.id }, NOW));
    expect(code(await addToCart(u.userId, { dish_id: dairy.id, avoid_allergens: ["dairy"] }, NOW))).toBe("ALLERGEN_CONFLICT");
  });

  it("a profile change after adding shows up as a violation when the cart is viewed", async () => {
    const u = await newUser({ diet: "nonveg", allergens: [], city: "Bengaluru" });
    const dairy = catalog.dishes.find((d) => (d.allergens ?? []).includes("dairy") && openIn("Bengaluru")(d))!;
    must(await addToCart(u.userId, { dish_id: dairy.id }, NOW));
    must(await updateProfile(u.userId, { allergens: ["dairy"] }));
    const v = must(await viewCart(u.userId, NOW));
    expect(v.violations.map((x) => x.code)).toContain("ALLERGEN_CONFLICT");
  });
});

describe("budgets", () => {
  it("the request budget is a hard limit and the error tells the agent not to raise it", async () => {
    const u = await newUser(vegPeanut);
    const d = safeDish(vegPeanut);
    const r: any = await addToCart(u.userId, { dish_id: d.id, quantity: 2, budget: d.price }, NOW);
    expect(r.error.code).toBe("BUDGET_EXCEEDED");
    expect(r.error.what_to_do).toMatch(/Do NOT raise the budget yourself/);
    expect(must(await viewCart(u.userId, NOW)).empty).toBe(true);
  });

  it("the budget is saved and enforced on later calls that omit it", async () => {
    const u = await newUser(vegPeanut);
    const d = safeDish(vegPeanut);
    must(await addToCart(u.userId, { dish_id: d.id, budget: d.price * 2 }, NOW));
    expect(code(await addToCart(u.userId, { dish_id: d.id, quantity: 2 }, NOW))).toBe("BUDGET_EXCEEDED");
    expect(must(await addToCart(u.userId, { dish_id: d.id, quantity: 1 }, NOW)).total).toBe(d.price * 2);
  });

  it("raising the budget explicitly works, warns with old and new, and needs a second confirmation", async () => {
    const u = await newUser(vegPeanut);
    const d = safeDish(vegPeanut);
    must(await addToCart(u.userId, { dish_id: d.id, budget: d.price }, NOW));
    const raised = must(await addToCart(u.userId, { dish_id: d.id, quantity: 1, budget: d.price * 5 }, NOW));
    expect(raised.warnings.find((x) => x.code === "BUDGET_RAISED")).toMatchObject({ old_budget: d.price, new_budget: d.price * 5 });
    expect(raised.requires_second_confirmation).toBe(true);
    expect(raised.second_confirm_reasons).toContain("BUDGET_RAISED");
    // lowering again keeps the reason
    const lowered = must(await addToCart(u.userId, { dish_id: d.id, quantity: 1, mode: "set", budget: d.price * 3 }, NOW));
    expect(lowered.second_confirm_reasons).toContain("BUDGET_RAISED");
    // and a raised budget is still a hard limit at its new value
    expect(code(await addToCart(u.userId, { dish_id: d.id, quantity: 5 }, NOW))).toBe("BUDGET_EXCEEDED");
  });

  it("a first-ever budget is not a raise", async () => {
    const u = await newUser(vegPeanut);
    const r = must(await addToCart(u.userId, { dish_id: safeDish(vegPeanut).id, budget: 100000 }, NOW));
    expect(r.second_confirm_reasons).not.toContain("BUDGET_RAISED");
    expect(r.warnings.map((w) => w.code)).not.toContain("BUDGET_RAISED");
  });

  it("the profile budget is soft: a warning plus a second confirmation reason, not a block", async () => {
    const u = await newUser({ ...vegPeanut, budget: 50 });
    const d = safeDish(vegPeanut, (x) => x.price > 50);
    const r = must(await addToCart(u.userId, { dish_id: d.id }, NOW));
    expect(r.warnings.map((w) => w.code)).toContain("OVER_PROFILE_BUDGET");
    expect(r.second_confirm_reasons).toContain("OVER_PROFILE_BUDGET");
    expect(r.requires_second_confirmation).toBe(true);
  });

  it("STRICT_PROFILE_BUDGET=true makes the profile budget a hard block", async () => {
    process.env.STRICT_PROFILE_BUDGET = "true";
    try {
      const u = await newUser({ ...vegPeanut, budget: 50 });
      const d = safeDish(vegPeanut, (x) => x.price > 50);
      expect(code(await addToCart(u.userId, { dish_id: d.id }, NOW))).toBe("BUDGET_EXCEEDED");
    } finally {
      delete process.env.STRICT_PROFILE_BUDGET;
    }
  });
});

describe("cart mutations supersede open confirmations", () => {
  it("any add marks the user's ISSUED confirmations SUPERSEDED", async () => {
    const u = await newUser(vegPeanut);
    const d = safeDish(vegPeanut);
    must(await addToCart(u.userId, { dish_id: d.id }, NOW));
    await getPool().query("insert into confirmations(id, user_id, cart_hash, total, expires_at) values ($1,$2,'h',1,$3)", [`cf_t_${u.userId}`, u.userId, new Date(NOW.getTime() + 600000)]);
    must(await addToCart(u.userId, { dish_id: d.id }, NOW));
    const { rows } = await getPool().query("select status from confirmations where user_id=$1", [u.userId]);
    expect(rows.map((r) => r.status)).toEqual(["SUPERSEDED"]);
  });
});

describe("a cart like a delivery app", () => {
  const first = safeDish(vegPeanut);
  const second = safeDish(vegPeanut, (d) => d.restaurant_id === first.restaurant_id && d.id !== first.id);
  const lines = async (userId: string) => must(await viewCart(userId, NOW)).lines.map((l) => [l.dish_id, l.qty]);

  it("keeps two dishes as two lines, raises a repeat, and removes on decrease to 0", async () => {
    const u = await newUser(vegPeanut);
    must(await addToCart(u.userId, { dish_id: first.id }, NOW));
    must(await addToCart(u.userId, { dish_id: second.id }, NOW));
    must(await addToCart(u.userId, { dish_id: first.id }, NOW));
    expect(await lines(u.userId)).toEqual(expect.arrayContaining([[first.id, 2], [second.id, 1]]));
    must(await addToCart(u.userId, { dish_id: first.id, mode: "set", quantity: 1 }, NOW));
    must(await addToCart(u.userId, { dish_id: first.id, mode: "set", quantity: 0 }, NOW));
    expect(await lines(u.userId)).toEqual([[second.id, 1]]);
  });

  it("blocks the old confirmation after a change", async () => {
    const u = await newUser(vegPeanut);
    must(await addToCart(u.userId, { dish_id: first.id }, NOW));
    const preview = must(await previewOrder(u.userId, {}, NOW));
    must(await addToCart(u.userId, { dish_id: first.id, mode: "set", quantity: 2 }, NOW));
    expect(code(await placeOrder(u.userId, { confirmation_id: preview.confirmation_id }, NOW))).toBe("CONFIRMATION_CART_CHANGED");
  });
});
