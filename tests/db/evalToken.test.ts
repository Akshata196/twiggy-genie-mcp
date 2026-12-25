import { describe, it, expect, beforeAll, afterAll, afterEach } from "vitest";
import { useTestDatabase, closeTestDatabase } from "./setup";
import { uniqueIp } from "./fixtures";
import { getPool } from "../../src/db/client";
import { POST } from "../../src/app/api/eval/token/route";
import { authenticate, login, createEvalToken } from "../../src/services/auth";
import { getProfile } from "../../src/services/profile";
import { handleMcpRequest } from "../../src/mcp/handler";

beforeAll(useTestDatabase);
afterAll(closeTestDatabase);
afterEach(() => {
  delete process.env.EVAL_TOKEN_LIMIT_PER_IP_HOUR;
});

function post(body: unknown, ip = uniqueIp(), raw?: string): Request {
  return new Request("https://twiggy.example/api/eval/token", {
    method: "POST",
    headers: { "content-type": "application/json", "x-forwarded-for": ip },
    body: raw ?? JSON.stringify(body),
  });
}
const good = { diet: "veg", allergens: ["peanut"], city: "Bengaluru", budget: 300 };

describe("POST /api/eval/token contract", () => {
  it("returns exactly {token} with status 200", async () => {
    const res = await POST(post(good));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(Object.keys(body)).toEqual(["token"]);
    expect(typeof body.token).toBe("string");
    expect(body.token.length).toBeGreaterThan(30);
  });

  it("the token is a real bearer token for a fresh eval user with the given profile", async () => {
    const { token } = await (await POST(post({ diet: "Vegetarian", allergens: ["Tree Nuts"], city: "Pune", budget: 400 }))).json();
    const auth = await authenticate(token);
    expect(auth).not.toBeNull();
    const profile = await getProfile(auth!.userId);
    expect(profile).toMatchObject({ diet: "veg", allergens: ["tree_nut"], city: "Pune", budget: 400, is_eval: true });
  });

  it("every call makes a different user (no shared state between tests)", async () => {
    const a = (await (await POST(post(good))).json()).token;
    const b = (await (await POST(post(good))).json()).token;
    expect((await authenticate(a))!.userId).not.toBe((await authenticate(b))!.userId);
  });

  it("the token also works on /mcp (it is a valid MCP bearer token) and a wrong one does not", async () => {
    const { token } = await (await POST(post(good))).json();
    const rpc = (t: string) =>
      new Request("https://twiggy.example/mcp", {
        method: "POST",
        headers: { "content-type": "application/json", accept: "application/json, text/event-stream", authorization: `Bearer ${t}` },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list", params: {} }),
      });
    expect((await handleMcpRequest(rpc(token))).status).toBe(200);
    expect((await handleMcpRequest(rpc("nope"))).status).toBe(401);
  });

  it("eval users cannot log in and have no password", async () => {
    const { token } = await (await POST(post(good))).json();
    const { userId } = (await authenticate(token))!;
    const row = (await getPool().query("select email, password_hash, is_eval from users where id=$1", [userId])).rows[0];
    expect(row.password_hash).toBeNull();
    expect(row.is_eval).toBe(true);
    const res = await login({ email: row.email, password: "" }, { ip: uniqueIp() });
    expect(res.ok).toBe(false);
    const res2 = await login({ email: row.email, password: "anything-at-all" }, { ip: uniqueIp() });
    expect(res2.ok === false && res2.error.code).toBe("INVALID_CREDENTIALS");
  });

  it("the token lives 48 hours", async () => {
    const { token } = await (await POST(post(good))).json();
    const { rows } = await getPool().query("select expires_at, kind from tokens where user_id=$1", [(await authenticate(token))!.userId]);
    const hours = (new Date(rows[0].expires_at).getTime() - Date.now()) / 3_600_000;
    expect(rows[0].kind).toBe("eval");
    expect(hours).toBeGreaterThan(47);
    expect(hours).toBeLessThanOrEqual(48.01);
  });

  it("an unknown city is stored, not rejected; budget and allergens are optional", async () => {
    const res = await POST(post({ diet: "nonveg", city: "Atlantis" }));
    expect(res.status).toBe(200);
    const { token } = await res.json();
    expect(await getProfile((await authenticate(token))!.userId)).toMatchObject({ city: "Atlantis", allergens: [], budget: null });
  });
});

describe("validation", () => {
  it.each([
    ["diet is not a known diet", { ...good, diet: "vegan" }],
    ["diet is a number", { ...good, diet: 5 }],
    ["allergens is not an array", { ...good, allergens: "peanut" }],
    ["allergens has a non-string", { ...good, allergens: [1] }],
    ["more than 20 allergens", { ...good, allergens: Array.from({ length: 21 }, (_, i) => `a${i}`) }],
    ["an allergen is longer than 40 characters", { ...good, allergens: ["x".repeat(41)] }],
    ["budget is negative", { ...good, budget: -1 }],
    ["budget is a fraction", { ...good, budget: 10.5 }],
    ["budget is text", { ...good, budget: "300" }],
    ["city is not text", { ...good, city: 7 }],
    ["body is an array", [good]],
    ["body is null", null],
  ])("400 when %s", async (_name, body) => {
    const res = await POST(post(body));
    expect(res.status).toBe(400);
    const json = await res.json();
    expect(json.error.code).toBe("INVALID_INPUT");
    expect(json.token).toBeUndefined();
  });

  it("400 for invalid JSON and 413 for a body over 4 KB", async () => {
    expect((await POST(post(null, uniqueIp(), "{not json"))).status).toBe(400);
    const big = JSON.stringify({ ...good, city: "x".repeat(5000) });
    expect((await POST(post(null, uniqueIp(), big))).status).toBe(413);
  });
});

describe("abuse limits", () => {
  it("returns 429 with Retry-After after the per-IP hourly limit (set to 3 here)", async () => {
    process.env.EVAL_TOKEN_LIMIT_PER_IP_HOUR = "3";
    const ip = uniqueIp();
    const statuses: number[] = [];
    let last!: Response;
    for (let i = 0; i < 5; i++) {
      last = await POST(post(good, ip));
      statuses.push(last.status);
    }
    expect(statuses).toEqual([200, 200, 200, 429, 429]);
    expect(Number(last.headers.get("retry-after"))).toBeGreaterThan(0);
    expect((await last.json()).error.code).toBe("RATE_LIMITED");
  });

  it("another IP is not affected", async () => {
    process.env.EVAL_TOKEN_LIMIT_PER_IP_HOUR = "1";
    await POST(post(good, "same-ip-1"));
    expect((await POST(post(good, uniqueIp()))).status).toBe(200);
  });

  it("the global daily cap refuses everyone once reached", async () => {
    const r = await createEvalToken(good, { ip: uniqueIp(), limits: { per_ip_per_hour: 1000, global_per_day: 0 } });
    expect(r.ok === false && r.error.code).toBe("RATE_LIMITED");
  });

  it("stale eval users (older than 48 hours) are deleted when a new token is made", async () => {
    const old = (await getPool().query("insert into users(email, is_eval, created_at) values ($1, true, now() - interval '3 days') returning id", [`old-${Date.now()}@eval.invalid`])).rows[0].id;
    const fresh = (await getPool().query("insert into users(email, is_eval, created_at) values ($1, true, now()) returning id", [`new-${Date.now()}@eval.invalid`])).rows[0].id;
    await POST(post(good));
    expect((await getPool().query("select 1 from users where id=$1", [old])).rowCount).toBe(0);
    expect((await getPool().query("select 1 from users where id=$1", [fresh])).rowCount).toBe(1);
  });
});
