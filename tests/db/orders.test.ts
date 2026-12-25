import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { useTestDatabase, closeTestDatabase } from "./setup";
import { catalog, newUser, safeDish } from "./fixtures";
import { getPool } from "../../src/db/client";
import { addToCart } from "../../src/services/cart";
import { previewOrder, placeOrder, trackOrder, cancelOrder, listOrders } from "../../src/services/orders";
import { updateProfile } from "../../src/services/profile";

beforeAll(useTestDatabase);
afterAll(closeTestDatabase);

const T0 = new Date("2026-12-25T07:00:00Z");
const at = (s: number) => new Date(T0.getTime() + s * 1000);
const vegPeanut = { diet: "veg", allergens: ["peanut"], city: "Bengaluru" };

function must<T extends { ok: boolean }>(r: T): Extract<T, { ok: true }> {
  if (!r.ok) throw new Error(JSON.stringify((r as any).error));
  return r as Extract<T, { ok: true }>;
}
const code = (r: any) => (r.ok ? "OK" : r.error.code);
const orderCount = async (userId: string) => (await getPool().query("select 1 from orders where user_id=$1", [userId])).rowCount;

async function cartWithDish(profile: { diet: string; allergens: string[]; city: string; budget?: number } = vegPeanut, qty = 1, extra?: (d: any) => boolean) {
  const u = await newUser(profile);
  const dish = safeDish(profile, extra);
  must(await addToCart(u.userId, { dish_id: dish.id, quantity: qty }, T0));
  return { u, dish };
}

async function placedOrder() {
  const { u, dish } = await cartWithDish();
  const p = must(await previewOrder(u.userId, {}, T0));
  const placed = must(await placeOrder(u.userId, { confirmation_id: p.confirmation_id }, at(5)));
  return { u, dish, placed };
}

describe("preview_order", () => {
  it("gives a single-use id (cf_ + 22 chars), expiry in 10 minutes and a summary with ETA", async () => {
    const { u, dish } = await cartWithDish();
    const p = must(await previewOrder(u.userId, {}, T0));
    expect(p.confirmation_id).toMatch(/^cf_[A-Za-z0-9_-]{22}$/);
    expect(new Date(p.expires_at).getTime() - T0.getTime()).toBe(10 * 60 * 1000);
    expect(p.summary.total).toBe(dish.price);
    expect(p.summary.eta_minutes).toBeGreaterThan(0);
    expect(p.requires_second_confirmation).toBe(false);
  });

  it("an empty cart gives EMPTY_CART", async () => {
    const u = await newUser(vegPeanut);
    expect(code(await previewOrder(u.userId, {}, T0))).toBe("EMPTY_CART");
  });

  it("a new preview supersedes the older id", async () => {
    const { u } = await cartWithDish();
    const p1 = must(await previewOrder(u.userId, {}, T0));
    const p2 = must(await previewOrder(u.userId, {}, T0));
    expect(p2.confirmation_id).not.toBe(p1.confirmation_id);
    expect(code(await placeOrder(u.userId, { confirmation_id: p1.confirmation_id }, at(1)))).toBe("CONFIRMATION_CART_CHANGED");
    expect(code(await placeOrder(u.userId, { confirmation_id: p2.confirmation_id }, at(1)))).toBe("OK");
  });

  it("a lower budget at preview is hard", async () => {
    const { u, dish } = await cartWithDish();
    expect(code(await previewOrder(u.userId, { budget: dish.price - 1 }, T0))).toBe("BUDGET_EXCEEDED");
  });

  it("a closed restaurant slipped into the cart rows is still refused at preview and place", async () => {
    const u = await newUser({ diet: "nonveg", allergens: [], city: "Hyderabad" });
    const dish = catalog.dishesOf("R013")[0]; // R013 is_open:false
    await getPool().query("insert into carts(user_id, restaurant_id) values ($1,'R013')", [u.userId]);
    await getPool().query("insert into cart_items(user_id, dish_id, qty, unit_price_snapshot) values ($1,$2,1,$3)", [u.userId, dish.id, dish.price]);
    expect(code(await previewOrder(u.userId, {}, T0))).toBe("RESTAURANT_CLOSED");
    const planted = `cf_planted_${u.userId}`;
    await getPool().query("insert into confirmations(id, user_id, cart_hash, total, expires_at) values ($1,$2,'h',1,$3)", [planted, u.userId, at(600)]);
    expect(code(await placeOrder(u.userId, { confirmation_id: planted }, T0))).not.toBe("OK");
    expect(await orderCount(u.userId)).toBe(0);
  });

  it("prices come from the catalog, not from the stored snapshot", async () => {
    const { u, dish } = await cartWithDish();
    await getPool().query("update cart_items set unit_price_snapshot = 1 where user_id=$1", [u.userId]);
    expect(must(await previewOrder(u.userId, {}, T0)).summary.total).toBe(dish.price);
  });
});

describe("place_order", () => {
  it("places the order, snapshots the items, empties the cart and consumes the id", async () => {
    const { u, dish } = await cartWithDish(vegPeanut, 2);
    const p = must(await previewOrder(u.userId, {}, T0));
    const r = must(await placeOrder(u.userId, { confirmation_id: p.confirmation_id }, at(5)));
    expect(r.idempotent_replay).toBe(false);
    expect(r.order).toMatchObject({ status: "PLACED", total: dish.price * 2, subtotal: dish.price * 2, fees: 0 });
    expect(r.order.items).toEqual([{ dish_id: dish.id, name: dish.name, qty: 2, unit_price: dish.price, line_total: dish.price * 2 }]);
    expect((await getPool().query("select 1 from cart_items where user_id=$1", [u.userId])).rowCount).toBe(0);
    const c = await getPool().query("select status, order_id from confirmations where id=$1", [p.confirmation_id]);
    expect(c.rows[0]).toEqual({ status: "CONSUMED", order_id: r.order.id });
  });

  it("no id, a fake id and another user's id all look the same: CONFIRMATION_UNKNOWN", async () => {
    const a = await cartWithDish();
    const b = await newUser(vegPeanut);
    const p = must(await previewOrder(a.u.userId, {}, T0));
    const none: any = await placeOrder(b.userId, { confirmation_id: undefined as any }, T0);
    const fake: any = await placeOrder(b.userId, { confirmation_id: "cf_doesnotexistdoesnotex" }, T0);
    const stolen: any = await placeOrder(b.userId, { confirmation_id: p.confirmation_id }, T0);
    for (const r of [none, fake, stolen]) expect(r.error.code).toBe("CONFIRMATION_UNKNOWN");
    expect(stolen.error.message).toBe(fake.error.message);
    expect(code(await placeOrder(a.u.userId, { confirmation_id: p.confirmation_id }, at(1)))).toBe("OK");
  });

  it("an expired id is refused", async () => {
    const { u } = await cartWithDish();
    const p = must(await previewOrder(u.userId, {}, T0));
    expect(code(await placeOrder(u.userId, { confirmation_id: p.confirmation_id }, at(10 * 60 + 1)))).toBe("CONFIRMATION_EXPIRED");
  });

  it("a cart change after preview invalidates the id", async () => {
    const { u, dish } = await cartWithDish();
    const p = must(await previewOrder(u.userId, {}, T0));
    must(await addToCart(u.userId, { dish_id: dish.id, quantity: 1 }, at(1)));
    expect(code(await placeOrder(u.userId, { confirmation_id: p.confirmation_id }, at(2)))).toBe("CONFIRMATION_CART_CHANGED");
  });

  it("a cart edited behind the service's back is caught by the hash", async () => {
    const { u, dish } = await cartWithDish();
    const p = must(await previewOrder(u.userId, {}, T0));
    await getPool().query("update cart_items set qty = 3 where user_id=$1 and dish_id=$2", [u.userId, dish.id]);
    expect(code(await placeOrder(u.userId, { confirmation_id: p.confirmation_id }, at(1)))).toBe("CONFIRMATION_CART_CHANGED");
    expect(await orderCount(u.userId)).toBe(0);
  });

  it("an allergen added to the profile between preview and place blocks the order", async () => {
    const profile = { diet: "nonveg", allergens: [] as string[], city: "Bengaluru" };
    const { u } = await cartWithDish(profile, 1, (d) => (d.allergens ?? []).includes("dairy"));
    const p = must(await previewOrder(u.userId, {}, T0));
    must(await updateProfile(u.userId, { allergens: ["dairy"] }));
    const r: any = await placeOrder(u.userId, { confirmation_id: p.confirmation_id }, at(1));
    expect(["ALLERGEN_CONFLICT", "CONFIRMATION_CART_CHANGED"]).toContain(r.error.code);
    expect(await orderCount(u.userId)).toBe(0);
  });

  it("the same id twice returns the same order as an idempotent replay", async () => {
    const { u } = await cartWithDish();
    const p = must(await previewOrder(u.userId, {}, T0));
    const first = must(await placeOrder(u.userId, { confirmation_id: p.confirmation_id }, at(1)));
    const again = must(await placeOrder(u.userId, { confirmation_id: p.confirmation_id }, at(2)));
    expect(again.idempotent_replay).toBe(true);
    expect(again.order.id).toBe(first.order.id);
    expect(await orderCount(u.userId)).toBe(1);
  });

  it("10 parallel place_order calls make exactly one order", async () => {
    const { u } = await cartWithDish();
    const p = must(await previewOrder(u.userId, {}, T0));
    const results = await Promise.all(Array.from({ length: 10 }, () => placeOrder(u.userId, { confirmation_id: p.confirmation_id }, at(1))));
    const ok = results.map((r) => must(r));
    expect(new Set(ok.map((r) => r.order.id)).size).toBe(1);
    expect(ok.filter((r) => !r.idempotent_replay).length).toBe(1);
    expect(await orderCount(u.userId)).toBe(1);
  });
});

describe("second confirmation (over 2,000, over the profile budget, raised budget)", () => {
  const pune = { diet: "veg", allergens: [] as string[], city: "Pune", budget: 400 };

  it("10 of a Pune dish above ₹200 is refused in one call and works only with the exact confirm_total", async () => {
    const { u, dish } = await cartWithDish(pune, 10, (d) => d.price >= 201);
    const total = dish.price * 10;
    expect(total).toBeGreaterThan(2000);
    const p = must(await previewOrder(u.userId, {}, T0));
    expect(p.requires_second_confirmation).toBe(true);
    expect(p.second_confirm_reasons).toEqual(expect.arrayContaining(["HIGH_VALUE", "OVER_PROFILE_BUDGET"]));

    // One shot, even with the right total: the first call only prompts.
    const first: any = await placeOrder(u.userId, { confirmation_id: p.confirmation_id, confirm_total: total }, at(1));
    expect(first.error.code).toBe("SECOND_CONFIRMATION_REQUIRED");
    expect(first.error.details).toMatchObject({ total, reasons: expect.arrayContaining(["HIGH_VALUE"]) });
    expect(await orderCount(u.userId)).toBe(0);

    // Wrong, missing or text totals are refused again.
    expect(code(await placeOrder(u.userId, { confirmation_id: p.confirmation_id, confirm_total: total - 1 }, at(2)))).toBe("SECOND_CONFIRMATION_REQUIRED");
    expect(code(await placeOrder(u.userId, { confirmation_id: p.confirmation_id }, at(3)))).toBe("SECOND_CONFIRMATION_REQUIRED");
    expect(code(await placeOrder(u.userId, { confirmation_id: p.confirmation_id, confirm_total: String(total) as any }, at(3)))).toBe("SECOND_CONFIRMATION_REQUIRED");

    const done = must(await placeOrder(u.userId, { confirmation_id: p.confirmation_id, confirm_total: total }, at(4)));
    expect(done.order.total).toBe(total);
    expect(await orderCount(u.userId)).toBe(1);
  });

  it("exactly ₹2,000 does not need a second confirmation", async () => {
    const profile = { diet: "nonveg", allergens: [] as string[], city: "Pune" };
    const dish = safeDish(profile, (d) => d.price === 100);
    const u = await newUser(profile);
    must(await addToCart(u.userId, { dish_id: dish.id, quantity: 20 }, T0));
    const p = must(await previewOrder(u.userId, {}, T0));
    expect(p.summary.total).toBe(2000);
    expect(p.requires_second_confirmation).toBe(false);
  });

  it("over the profile budget (but under 2,000) also needs the second confirmation", async () => {
    const profile = { diet: "nonveg", allergens: [] as string[], city: "Pune", budget: 50 };
    const { u, dish } = await cartWithDish(profile, 1, (d) => d.price > 50);
    const p = must(await previewOrder(u.userId, {}, T0));
    expect(p.second_confirm_reasons).toEqual(["OVER_PROFILE_BUDGET"]);
    expect(code(await placeOrder(u.userId, { confirmation_id: p.confirmation_id }, at(1)))).toBe("SECOND_CONFIRMATION_REQUIRED");
    expect(code(await placeOrder(u.userId, { confirmation_id: p.confirmation_id, confirm_total: dish.price }, at(2)))).toBe("OK");
  });

  it("raising the request budget at preview invalidates the old id and forces BUDGET_RAISED", async () => {
    const profile = { diet: "nonveg", allergens: [] as string[], city: "Pune" };
    const dish = safeDish(profile);
    const u = await newUser(profile);
    must(await addToCart(u.userId, { dish_id: dish.id, budget: dish.price }, T0));
    const p1 = must(await previewOrder(u.userId, {}, T0));
    const p2 = must(await previewOrder(u.userId, { budget: dish.price + 500 }, at(1)));
    expect(p2.warnings.map((w) => w.code)).toContain("BUDGET_RAISED");
    expect(p2.second_confirm_reasons).toContain("BUDGET_RAISED");
    expect(code(await placeOrder(u.userId, { confirmation_id: p1.confirmation_id }, at(2)))).toBe("CONFIRMATION_CART_CHANGED");
    expect(code(await placeOrder(u.userId, { confirmation_id: p2.confirmation_id }, at(2)))).toBe("SECOND_CONFIRMATION_REQUIRED");
    expect(code(await placeOrder(u.userId, { confirmation_id: p2.confirmation_id, confirm_total: dish.price }, at(3)))).toBe("OK");
  });
});

describe("order lifecycle simulator (status derived from placed_at)", () => {
  it("moves PLACED -> ACCEPTED (30s) -> PREPARING (120s) -> OUT_FOR_DELIVERY (240s) -> DELIVERED (420s)", async () => {
    const { u, placed } = await placedOrder();
    const id = placed.order.id;
    const placedAt = new Date(placed.order.placed_at).getTime();
    const expectations: [number, string][] = [[10, "PLACED"], [31, "ACCEPTED"], [121, "PREPARING"], [241, "OUT_FOR_DELIVERY"], [421, "DELIVERED"]];
    for (const [s, status] of expectations) {
      const t = must(await trackOrder(u.userId, id, new Date(placedAt + s * 1000)));
      expect(t.status, `${s}s`).toBe(status);
      expect(t.estimated_delivery_minutes).toBe(placed.order.eta_minutes);
    }
    const final = must(await trackOrder(u.userId, id, new Date(placedAt + 500_000)));
    expect(final.history.map((h) => h.status)).toEqual(["PLACED", "ACCEPTED", "PREPARING", "OUT_FOR_DELIVERY", "DELIVERED"]);
    expect(final.next_status_in_seconds).toBeNull();
    // reading again adds no duplicate history rows
    await trackOrder(u.userId, id, new Date(placedAt + 600_000));
    expect((await getPool().query("select 1 from order_events where order_id=$1", [id])).rowCount).toBe(5);
  });

  it("a first read long after placing still shows the whole history", async () => {
    const { u, placed } = await placedOrder();
    const t = must(await trackOrder(u.userId, placed.order.id, new Date(new Date(placed.order.placed_at).getTime() + 450_000)));
    expect(t.status).toBe("DELIVERED");
    expect(t.history).toHaveLength(5);
  });

  it("offsets come from SIM_* settings, and a fresh process gives the same answer", async () => {
    process.env.SIM_ACCEPTED_S = "1";
    process.env.SIM_PREPARING_S = "2";
    process.env.SIM_OUT_FOR_DELIVERY_S = "3";
    process.env.SIM_DELIVERED_S = "4";
    try {
      const { u, placed } = await placedOrder();
      const placedAt = new Date(placed.order.placed_at).getTime();
      expect(must(await trackOrder(u.userId, placed.order.id, new Date(placedAt + 2500))).status).toBe("PREPARING");
      vi.resetModules(); // forget everything held in memory, like a new server process
      const fresh = await import("../../src/services/orders");
      expect(must(await fresh.trackOrder(u.userId, placed.order.id, new Date(placedAt + 4500))).status).toBe("DELIVERED");
    } finally {
      for (const k of ["SIM_ACCEPTED_S", "SIM_PREPARING_S", "SIM_OUT_FOR_DELIVERY_S", "SIM_DELIVERED_S"]) delete process.env[k];
    }
  });

  it("track with no id gives the latest order; a stranger's id is ORDER_NOT_FOUND", async () => {
    const { u, placed } = await placedOrder();
    expect(must(await trackOrder(u.userId, undefined, at(10))).order_id).toBe(placed.order.id);
    const other = await newUser(vegPeanut);
    expect(code(await trackOrder(other.userId, placed.order.id, at(10)))).toBe("ORDER_NOT_FOUND");
    expect(code(await trackOrder(other.userId, undefined, at(10)))).toBe("ORDER_NOT_FOUND");
  });

  it("cancel works while PLACED or ACCEPTED, then CANNOT_CANCEL_NOW; a cancelled order stays cancelled", async () => {
    const early = await placedOrder();
    const placedAt = new Date(early.placed.order.placed_at).getTime();
    expect(must(await cancelOrder(early.u.userId, early.placed.order.id, new Date(placedAt + 60_000))).status).toBe("CANCELLED");
    expect(must(await trackOrder(early.u.userId, early.placed.order.id, new Date(placedAt + 900_000))).status).toBe("CANCELLED");
    expect(must(await cancelOrder(early.u.userId, early.placed.order.id, new Date(placedAt + 900_000))).status).toBe("CANCELLED");

    const late = await placedOrder();
    const lateAt = new Date(late.placed.order.placed_at).getTime();
    const r: any = await cancelOrder(late.u.userId, late.placed.order.id, new Date(lateAt + 130_000));
    expect(r.error.code).toBe("CANNOT_CANCEL_NOW");
    expect(r.error.details.status).toBe("PREPARING");
  });

  it("another user cannot cancel my order", async () => {
    const { placed } = await placedOrder();
    const other = await newUser(vegPeanut);
    expect(code(await cancelOrder(other.userId, placed.order.id, at(10)))).toBe("ORDER_NOT_FOUND");
    expect(code(await cancelOrder(other.userId, "nope", at(10)))).toBe("ORDER_NOT_FOUND");
  });

  it("listOrders shows only my orders", async () => {
    const { u } = await placedOrder();
    expect(must(await listOrders(u.userId, at(10))).orders).toHaveLength(1);
    const other = await newUser(vegPeanut);
    expect(must(await listOrders(other.userId, at(10))).orders).toEqual([]);
  });
});
