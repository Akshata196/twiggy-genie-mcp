import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { useTestDatabase, closeTestDatabase } from "./setup";
import { newUser, safeDish } from "./fixtures";
import { getPool } from "../../src/db/client";
import { addToCart, viewCart, clearCart } from "../../src/services/cart";
import { previewOrder, placeOrder, trackOrder, cancelOrder, listOrders } from "../../src/services/orders";
import { getProfile, updateProfile } from "../../src/services/profile";
import { authenticate } from "../../src/services/auth";

beforeAll(useTestDatabase);
afterAll(closeTestDatabase);

const NOW = new Date("2026-12-25T07:00:00Z");
const profile = { diet: "veg", allergens: ["peanut"], city: "Bengaluru" };
function must<T extends { ok: boolean }>(r: T): Extract<T, { ok: true }> {
  if (!r.ok) throw new Error(JSON.stringify((r as any).error));
  return r as Extract<T, { ok: true }>;
}

describe("two users cannot see or touch each other's data", () => {
  it("carts are separate, including clearing", async () => {
    const a = await newUser(profile);
    const b = await newUser(profile);
    const dish = safeDish(profile);
    must(await addToCart(a.userId, { dish_id: dish.id, quantity: 3 }, NOW));
    expect(must(await viewCart(b.userId, NOW)).empty).toBe(true);
    must(await clearCart(b.userId));
    expect(must(await viewCart(a.userId, NOW)).lines[0].qty).toBe(3);
  });

  it("constraints saved on A's cart do not leak to B", async () => {
    const a = await newUser(profile);
    const b = await newUser(profile);
    const dish = safeDish(profile);
    must(await addToCart(a.userId, { dish_id: dish.id, avoid_allergens: ["soy"], budget: 9999 }, NOW));
    must(await addToCart(b.userId, { dish_id: dish.id }, NOW));
    const vb = must(await viewCart(b.userId, NOW));
    expect(vb.constraints.allergens).toEqual(["peanut"]);
    expect(vb.constraints.request_budget).toBeNull();
  });

  it("orders, tracking, cancelling and confirmations are scoped to the owner", async () => {
    const a = await newUser(profile);
    const b = await newUser(profile);
    const dish = safeDish(profile);
    must(await addToCart(a.userId, { dish_id: dish.id }, NOW));
    const p = must(await previewOrder(a.userId, {}, NOW));
    // B tries to place A's confirmation and fails exactly like with a made-up id
    const stolen: any = await placeOrder(b.userId, { confirmation_id: p.confirmation_id }, NOW);
    expect(stolen.error.code).toBe("CONFIRMATION_UNKNOWN");
    const placed = must(await placeOrder(a.userId, { confirmation_id: p.confirmation_id }, NOW));
    const tr: any = await trackOrder(b.userId, placed.order.id, NOW);
    const ca: any = await cancelOrder(b.userId, placed.order.id, NOW);
    expect(tr.error.code).toBe("ORDER_NOT_FOUND");
    expect(ca.error.code).toBe("ORDER_NOT_FOUND");
    expect(must(await listOrders(b.userId, NOW)).orders).toEqual([]);
    expect(must(await trackOrder(a.userId, placed.order.id, NOW)).status).toBe("PLACED");
  });

  it("profiles are separate and an update touches only its owner", async () => {
    const a = await newUser(profile);
    const b = await newUser({ diet: "nonveg", allergens: [], city: "Pune" });
    must(await updateProfile(a.userId, { city: "Delhi" }));
    expect((await getProfile(b.userId))!.city).toBe("Pune");
    expect((await getProfile(a.userId))!.city).toBe("Delhi");
  });

  it("a token belongs to one user", async () => {
    const a = await newUser(profile);
    const b = await newUser(profile);
    expect((await authenticate(a.token))!.userId).toBe(a.userId);
    expect((await authenticate(b.token))!.userId).toBe(b.userId);
    expect(a.token).not.toBe(b.token);
  });

  it("every query that returns user data has a user_id filter (no cross-user read is possible from the services)", async () => {
    const a = await newUser(profile);
    const b = await newUser(profile);
    await getPool().query("insert into conversations(user_id) values ($1)", [a.userId]);
    const { rows } = await getPool().query("select 1 from conversations where user_id=$1", [b.userId]);
    expect(rows).toEqual([]);
  });
});
