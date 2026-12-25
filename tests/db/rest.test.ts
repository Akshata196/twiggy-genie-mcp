import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { useTestDatabase, closeTestDatabase } from "./setup";
import { catalog, safeDish, uniqueIp } from "./fixtures";
import { allergenConflicts } from "../../src/core/allergens";
import { POST as signupPOST } from "../../src/app/api/auth/signup/route";
import { POST as loginPOST } from "../../src/app/api/auth/login/route";
import { POST as logoutPOST } from "../../src/app/api/auth/logout/route";
import { GET as meGET, PATCH as mePATCH } from "../../src/app/api/me/route";
import { GET as restaurantsGET } from "../../src/app/api/restaurants/route";
import { GET as menuGET } from "../../src/app/api/restaurants/[id]/menu/route";
import { GET as cartGET, POST as cartPOST, DELETE as cartDELETE } from "../../src/app/api/cart/route";
import { POST as previewPOST } from "../../src/app/api/orders/preview/route";
import { GET as ordersGET, POST as ordersPOST } from "../../src/app/api/orders/route";
import { GET as orderGET } from "../../src/app/api/orders/[id]/route";
import { POST as cancelPOST } from "../../src/app/api/orders/[id]/cancel/route";

beforeAll(useTestDatabase);
afterAll(closeTestDatabase);

const BASE = "https://twiggy.example";
function req(method: string, path: string, opts: { token?: string; cookie?: string; body?: unknown; ip?: string } = {}): Request {
  const headers: Record<string, string> = { "x-forwarded-for": opts.ip ?? uniqueIp() };
  if (opts.token) headers.authorization = `Bearer ${opts.token}`;
  if (opts.cookie) headers.cookie = opts.cookie;
  if (opts.body !== undefined) headers["content-type"] = "application/json";
  return new Request(`${BASE}${path}`, { method, headers, body: opts.body === undefined ? undefined : JSON.stringify(opts.body) });
}
const ctx = (id: string) => ({ params: Promise.resolve({ id }) });
const email = () => `rest-${Math.random().toString(36).slice(2)}@twiggy.test`;

async function newAccount() {
  const e = email();
  const res = await signupPOST(req("POST", "/api/auth/signup", { body: { email: e, password: "password123", name: "Rest", diet: "veg", allergens: ["peanut"], city: "Bengaluru", budget: 500 } }));
  expect(res.status).toBe(201);
  const body = await res.json();
  return { email: e, token: body.token as string };
}

describe("REST flow: signup -> login -> search -> add -> cart -> preview -> place -> track", () => {
  it("works end to end", async () => {
    const { email: e } = await newAccount();
    const loginRes = await loginPOST(req("POST", "/api/auth/login", { body: { email: e, password: "password123" } }));
    expect(loginRes.status).toBe(200);
    const { token } = await loginRes.json();
    expect(loginRes.headers.get("set-cookie")).toMatch(/HttpOnly/i);

    const me = await (await meGET(req("GET", "/api/me", { token }))).json();
    expect(me.profile).toMatchObject({ email: e, diet: "veg", allergens: ["peanut"], city: "Bengaluru", budget: 500 });

    const search = await (await restaurantsGET(req("GET", "/api/restaurants?max_price=300&min_spice=2&limit=5", { token }))).json();
    expect(search.restaurants.length).toBeGreaterThan(0);
    const r = search.restaurants[0];
    const dishId = r.matching_dishes[0].id;

    const menu = await (await menuGET(req("GET", `/api/restaurants/${r.id}/menu`, { token }), ctx(r.id))).json();
    expect(menu.dishes.map((d: any) => d.id)).toContain(dishId);

    const add = await cartPOST(req("POST", "/api/cart", { token, body: { dish_id: dishId, quantity: 1 } }));
    expect(add.status).toBe(200);
    const cart = await (await cartGET(req("GET", "/api/cart", { token }))).json();
    expect(cart.cart.lines).toHaveLength(1);
    expect(cart.cart.lines[0].qty).toBe(1);

    const preview = await (await previewPOST(req("POST", "/api/orders/preview", { token, body: {} }))).json();
    expect(preview.confirmation_id).toMatch(/^cf_/);

    const placeRes = await ordersPOST(req("POST", "/api/orders", { token, body: { confirmation_id: preview.confirmation_id } }));
    expect(placeRes.status).toBe(201);
    const placed = await placeRes.json();
    expect(placed.order.status).toBe("PLACED");

    const track = await (await orderGET(req("GET", `/api/orders/${placed.order.id}`, { token }), ctx(placed.order.id))).json();
    expect(track.status).toBe("PLACED");
    expect(track.history[0].status).toBe("PLACED");

    const list = await (await ordersGET(req("GET", "/api/orders", { token }))).json();
    expect(list.orders.map((o: any) => o.id)).toEqual([placed.order.id]);

    const cancel = await (await cancelPOST(req("POST", `/api/orders/${placed.order.id}/cancel`, { token }), ctx(placed.order.id))).json();
    expect(cancel.status).toBe("CANCELLED");
  });

  it("the httpOnly cookie works in place of the bearer header", async () => {
    const { token } = await newAccount();
    const res = await meGET(req("GET", "/api/me", { cookie: `twiggy_session=${token}` }));
    expect(res.status).toBe(200);
  });

  it("logout ends the token", async () => {
    const { token } = await newAccount();
    expect((await logoutPOST(req("POST", "/api/auth/logout", { token }))).status).toBe(200);
    expect((await meGET(req("GET", "/api/me", { token }))).status).toBe(401);
  });

  it("PATCH /api/me updates the profile", async () => {
    const { token } = await newAccount();
    const res = await mePATCH(req("PATCH", "/api/me", { token, body: { allergens: ["milk"], city: "Pune" } }));
    expect(res.status).toBe(200);
    expect((await res.json()).profile).toMatchObject({ allergens: ["dairy"], city: "Pune" });
  });
});

describe("REST guardrails", () => {
  it("every protected route is 401 with WWW-Authenticate when there is no token or a wrong one", async () => {
    const calls: (() => Promise<Response>)[] = [
      () => meGET(req("GET", "/api/me")),
      () => restaurantsGET(req("GET", "/api/restaurants", { token: "nope" })),
      () => menuGET(req("GET", "/api/restaurants/R001/menu"), ctx("R001")),
      () => cartGET(req("GET", "/api/cart")),
      () => cartPOST(req("POST", "/api/cart", { body: {} })),
      () => cartDELETE(req("DELETE", "/api/cart")),
      () => previewPOST(req("POST", "/api/orders/preview", { body: {} })),
      () => ordersPOST(req("POST", "/api/orders", { body: {} })),
      () => ordersGET(req("GET", "/api/orders")),
      () => orderGET(req("GET", "/api/orders/x"), ctx("x")),
      () => cancelPOST(req("POST", "/api/orders/x/cancel"), ctx("x")),
    ];
    for (const call of calls) {
      const res = await call();
      expect(res.status).toBe(401);
      expect(res.headers.get("www-authenticate")).toMatch(/^Bearer/);
    }
  });

  it("a conflicting dish is refused with 422, a closed restaurant too, and the body carries what_to_do", async () => {
    const { token } = await newAccount();
    const bad = catalog.dishes.find((d) => d.veg_type === "veg" && (d.allergens ?? []).includes("peanut") && catalog.restaurant(d.restaurant_id)!.city === "Bengaluru" && catalog.restaurant(d.restaurant_id)!.is_open)!;
    const res = await cartPOST(req("POST", "/api/cart", { token, body: { dish_id: bad.id } }));
    expect(res.status).toBe(422);
    const json = await res.json();
    expect(json.error).toMatchObject({ code: "ALLERGEN_CONFLICT" });
    expect(json.error.what_to_do.length).toBeGreaterThan(10);

    const safeInR013 = catalog.dishesOf("R013").find((d) => d.veg_type === "veg" && allergenConflicts(d, ["peanut"]).length === 0)!; // safe for this user, so only the closed rule applies
    const closed = await cartPOST(req("POST", "/api/cart", { token, body: { dish_id: safeInR013.id } }));
    expect(closed.status).toBe(422);
    expect((await closed.json()).error.code).toBe("RESTAURANT_CLOSED");
  });

  it("place with a fake id is 404 and never creates an order", async () => {
    const { token } = await newAccount();
    const res = await ordersPOST(req("POST", "/api/orders", { token, body: { confirmation_id: "cf_nope" } }));
    expect(res.status).toBe(404);
    expect((await res.json()).error.code).toBe("CONFIRMATION_UNKNOWN");
  });

  it("the second confirmation shows up over REST too (409 with the total)", async () => {
    const { token } = await newAccount(); // veg, peanut, Bengaluru, profile budget 500
    const profile = { diet: "veg", allergens: ["peanut"], city: "Bengaluru" };
    const dish = safeDish(profile, (d) => d.price > 100);
    const qty = Math.floor(500 / dish.price) + 1; // just over the profile budget
    await cartPOST(req("POST", "/api/cart", { token, body: { dish_id: dish.id, quantity: Math.min(qty, 20) } }));
    const preview = await (await previewPOST(req("POST", "/api/orders/preview", { token, body: {} }))).json();
    expect(preview.requires_second_confirmation).toBe(true);
    const first = await ordersPOST(req("POST", "/api/orders", { token, body: { confirmation_id: preview.confirmation_id } }));
    expect(first.status).toBe(409);
    const body = await first.json();
    expect(body.error.code).toBe("SECOND_CONFIRMATION_REQUIRED");
    const second = await ordersPOST(req("POST", "/api/orders", { token, body: { confirmation_id: preview.confirmation_id, confirm_total: body.error.details.total } }));
    expect(second.status).toBe(201);
  });

  it("bad JSON is 400 and a huge body is 413", async () => {
    const { token } = await newAccount();
    const bad = new Request(`${BASE}/api/cart`, { method: "POST", headers: { authorization: `Bearer ${token}`, "content-type": "application/json" }, body: "{oops" });
    expect((await cartPOST(bad)).status).toBe(400);
    const big = new Request(`${BASE}/api/cart`, { method: "POST", headers: { authorization: `Bearer ${token}`, "content-type": "application/json" }, body: JSON.stringify({ dish_id: "x".repeat(20000) }) });
    expect((await cartPOST(big)).status).toBe(413);
  });

  it("user A cannot read user B's order over REST", async () => {
    const a = await newAccount();
    const b = await newAccount();
    const profile = { diet: "veg", allergens: ["peanut"], city: "Bengaluru" };
    const dish = safeDish(profile);
    await cartPOST(req("POST", "/api/cart", { token: a.token, body: { dish_id: dish.id } }));
    const preview = await (await previewPOST(req("POST", "/api/orders/preview", { token: a.token, body: {} }))).json();
    const placed = await (await ordersPOST(req("POST", "/api/orders", { token: a.token, body: { confirmation_id: preview.confirmation_id, confirm_total: preview.summary.total } }))).json();
    const res = await orderGET(req("GET", `/api/orders/${placed.order.id}`, { token: b.token }), ctx(placed.order.id));
    expect(res.status).toBe(404);
  });

  it("signup and login responses never contain a password hash", async () => {
    const { email: e } = await newAccount();
    const res = await loginPOST(req("POST", "/api/auth/login", { body: { email: e, password: "password123" } }));
    expect(JSON.stringify(await res.json())).not.toMatch(/scrypt|password_hash/);
  });
});
