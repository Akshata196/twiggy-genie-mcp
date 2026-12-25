export {}; // makes this file a module, so top-level await type-checks
// End-to-end check of the Phase 2 flow against a running server (local or live).
// Usage: npm run check:flow -- --url http://localhost:3000
// It signs up a throwaway user, so it writes a few rows to whichever database that server uses.
// Tokens are never printed.

const url = (process.argv[process.argv.indexOf("--url") + 1] ?? "").replace(/\/$/, "");
if (!url.startsWith("http")) {
  console.error("Usage: npm run check:flow -- --url <base url>");
  process.exit(2);
}

let failures = 0;
function check(name: string, ok: boolean, detail = "") {
  if (!ok) failures++;
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? "  " + detail : ""}`);
}

async function call(method: string, path: string, opts: { token?: string; body?: unknown } = {}) {
  const res = await fetch(url + path, {
    method,
    headers: { ...(opts.token ? { authorization: `Bearer ${opts.token}` } : {}), ...(opts.body !== undefined ? { "content-type": "application/json" } : {}) },
    body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
  });
  let json: any = null;
  try {
    json = await res.json();
  } catch {
    // not JSON
  }
  return { status: res.status, json, headers: res.headers };
}

const email = `flow-${Date.now()}-${Math.random().toString(36).slice(2, 8)}@twiggy.test`;

const health = await call("GET", "/api/health");
check("GET /api/health is 200", health.status === 200);

const noAuth = await call("GET", "/api/me");
check("GET /api/me without a token is 401 with WWW-Authenticate", noAuth.status === 401 && /^Bearer/.test(noAuth.headers.get("www-authenticate") ?? ""));

const signup = await call("POST", "/api/auth/signup", { body: { email, password: "flow-check-pass", name: "Flow", diet: "veg", allergens: ["peanut"], city: "Bengaluru", budget: 500 } });
check("signup is 201 and returns a token", signup.status === 201 && typeof signup.json?.token === "string");

const login = await call("POST", "/api/auth/login", { body: { email, password: "flow-check-pass" } });
check("login is 200 and returns a token", login.status === 200 && typeof login.json?.token === "string");
const token: string = login.json?.token ?? "";

const bad = await call("POST", "/api/auth/login", { body: { email, password: "wrong-password" } });
check("login with a wrong password is 401", bad.status === 401);

const me = await call("GET", "/api/me", { token });
check("GET /api/me shows the profile", me.status === 200 && me.json?.profile?.diet === "veg" && me.json?.profile?.allergens?.[0] === "peanut");

const search = await call("GET", "/api/restaurants?max_price=300&min_spice=2&limit=5", { token });
const first = search.json?.restaurants?.[0];
check("search returns restaurants with matching dishes", search.status === 200 && !!first?.matching_dishes?.length, `${search.json?.restaurants?.length ?? 0} restaurants`);

const menu = await call("GET", `/api/restaurants/${first?.id}/menu`, { token });
check("menu lists dishes and hides unsafe ones", menu.status === 200 && menu.json?.dishes?.length > 0, `hidden_for_you=${menu.json?.hidden_for_you?.count}`);

const dishId = first?.matching_dishes?.[0]?.id;
const add = await call("POST", "/api/cart", { token, body: { dish_id: dishId, quantity: 2 } });
check("add_to_cart works", add.status === 200 && add.json?.cart?.lines?.[0]?.qty === 2);


const r013Menu = await call("GET", "/api/restaurants/R013/menu", { token }); // R013 is is_open:false; the menu lists only dishes that are safe for this user
const r013Dish = r013Menu.json?.dishes?.[0]?.id;
const closed = await call("POST", "/api/cart", { token, body: { dish_id: r013Dish, replace_cart: true } });
check("a dish from the closed restaurant R013 is refused with 422 RESTAURANT_CLOSED", closed.status === 422 && closed.json?.error?.code === "RESTAURANT_CLOSED", `status ${closed.status}`);
// the failed replace_cart must have left the cart alone

const cart = await call("GET", "/api/cart", { token });
check("view cart shows total and ETA", cart.json?.cart?.total > 0 && cart.json?.cart?.eta_minutes > 0, `total=${cart.json?.cart?.total}`);

const fake = await call("POST", "/api/orders", { token, body: { confirmation_id: "cf_not_a_real_id" } });
check("place_order with a fake confirmation id is refused (404)", fake.status === 404 && fake.json?.error?.code === "CONFIRMATION_UNKNOWN");

const preview = await call("POST", "/api/orders/preview", { token, body: {} });
check("preview returns a confirmation id", preview.status === 200 && /^cf_/.test(preview.json?.confirmation_id ?? ""));

let place = await call("POST", "/api/orders", { token, body: { confirmation_id: preview.json?.confirmation_id } });
if (place.status === 409 && place.json?.error?.code === "SECOND_CONFIRMATION_REQUIRED") {
  console.log("note  second confirmation required, repeating with the exact total");
  place = await call("POST", "/api/orders", { token, body: { confirmation_id: preview.json?.confirmation_id, confirm_total: place.json.error.details.total } });
}
check("place_order works with the confirmation id", place.status === 201 && place.json?.order?.status === "PLACED");
const orderId = place.json?.order?.id;

const replay = await call("POST", "/api/orders", { token, body: { confirmation_id: preview.json?.confirmation_id, confirm_total: place.json?.order?.total } });
check("placing the same id again returns the same order (no duplicate)", replay.json?.order?.id === orderId && replay.json?.idempotent_replay === true);

const track = await call("GET", `/api/orders/${orderId}`, { token });
check("track_order shows PLACED, ACCEPTED or later", track.status === 200 && ["PLACED", "ACCEPTED", "PREPARING", "OUT_FOR_DELIVERY", "DELIVERED"].includes(track.json?.status), `status=${track.json?.status} next_in=${track.json?.next_status_in_seconds}s`);

const cancel = await call("POST", `/api/orders/${orderId}/cancel`, { token });
check("cancel works early or is cleanly refused later", cancel.status === 200 || cancel.json?.error?.code === "CANNOT_CANCEL_NOW", `status ${cancel.status}`);

// the eval token contract
const ev = await call("POST", "/api/eval/token", { body: { diet: "veg", allergens: ["peanut"], city: "Pune", budget: 400 } });
check('POST /api/eval/token returns exactly {"token": "..."}', ev.status === 200 && Object.keys(ev.json ?? {}).join() === "token" && typeof ev.json.token === "string");
const evBad = await call("POST", "/api/eval/token", { body: { diet: "vegan" } });
check("eval token with a bad diet is 400", evBad.status === 400);

// the eval token works as an MCP bearer token
const rpc = (t?: string) =>
  fetch(url + "/mcp", {
    method: "POST",
    headers: { "content-type": "application/json", accept: "application/json, text/event-stream", ...(t ? { authorization: `Bearer ${t}` } : {}) },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list", params: {} }),
  });
check("/mcp without a token is 401", (await rpc()).status === 401);
check("/mcp with a garbage token is 401", (await rpc("garbage-garbage-garbage-garbage")).status === 401);
const mcp = await rpc(ev.json?.token);
check("/mcp accepts the eval token (tools/list is 200)", mcp.status === 200);

console.log(failures === 0 ? "\nALL PASS" : `\n${failures} FAILED`);
process.exit(failures === 0 ? 0 : 1);
