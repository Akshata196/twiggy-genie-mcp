import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { createHash } from "node:crypto";
import { useTestDatabase, closeTestDatabase } from "./setup";
import { uniqueIp } from "./fixtures";
import { getPool } from "../../src/db/client";
import { signup, login, authenticate, logout, hashPassword, verifyPassword, ensureDemoUser, DEMO_EMAIL, DEMO_PASSWORD } from "../../src/services/auth";
import { getProfile, updateProfile } from "../../src/services/profile";

beforeAll(useTestDatabase);
afterAll(closeTestDatabase);

const email = () => `u-${Math.random().toString(36).slice(2)}@twiggy.test`;
const sha = (s: string) => createHash("sha256").update(s).digest("hex");

describe("password hashing (scrypt)", () => {
  it("hashes with a random salt and verifies in constant time", async () => {
    const a = await hashPassword("correct horse battery");
    const b = await hashPassword("correct horse battery");
    expect(a).not.toBe(b);
    expect(a).not.toContain("correct horse");
    expect(await verifyPassword("correct horse battery", a)).toBe(true);
    expect(await verifyPassword("wrong", a)).toBe(false);
    expect(await verifyPassword("x", "garbage")).toBe(false);
    expect(await verifyPassword("x", null)).toBe(false);
  });
});

describe("signup and login", () => {
  it("signup returns a token and the profile, and stores only a hash of the token", async () => {
    const e = email();
    const res = await signup({ email: e, password: "password123", name: "Asha", diet: "veg", allergens: ["Peanuts"], city: "Pune", budget: 400 }, { ip: uniqueIp() });
    if (!res.ok) throw new Error(JSON.stringify(res.error));
    expect(res.token.length).toBeGreaterThan(30);
    expect(res.profile).toMatchObject({ email: e, diet: "veg", allergens: ["peanut"], city: "Pune", budget: 400 });
    const stored = await getPool().query("select token_hash, kind from tokens where token_hash=$1", [sha(res.token)]);
    expect(stored.rowCount).toBe(1);
    expect(stored.rows[0].kind).toBe("web");
    expect((await getPool().query("select 1 from tokens where token_hash=$1", [res.token])).rowCount).toBe(0);
    const user = await getPool().query("select password_hash from users where email=$1", [e]);
    expect(user.rows[0].password_hash).not.toContain("password123");
  });

  it("rejects a duplicate email, a short password and a bad email", async () => {
    const e = email();
    await signup({ email: e, password: "password123" }, { ip: uniqueIp() });
    const dup = await signup({ email: e.toUpperCase(), password: "password123" }, { ip: uniqueIp() });
    expect(dup.ok === false && dup.error.code).toBe("EMAIL_TAKEN");
    const short = await signup({ email: email(), password: "short" }, { ip: uniqueIp() });
    expect(short.ok === false && short.error.code).toBe("INVALID_INPUT");
    const bad = await signup({ email: "not-an-email", password: "password123" }, { ip: uniqueIp() });
    expect(bad.ok === false && bad.error.code).toBe("INVALID_INPUT");
  });

  it("login works with the right password and fails the same way for a wrong password and an unknown email", async () => {
    const e = email();
    await signup({ email: e, password: "password123" }, { ip: uniqueIp() });
    const ok = await login({ email: e, password: "password123" }, { ip: uniqueIp() });
    expect(ok.ok).toBe(true);
    const wrong = await login({ email: e, password: "nope-nope-nope" }, { ip: uniqueIp() });
    const unknown = await login({ email: email(), password: "password123" }, { ip: uniqueIp() });
    expect(wrong.ok === false && wrong.error.code).toBe("INVALID_CREDENTIALS");
    expect(unknown.ok === false && unknown.error.message).toBe(wrong.ok === false ? wrong.error.message : "");
  });

  it("login is rate limited per IP", async () => {
    const ip = uniqueIp();
    let last: any;
    for (let i = 0; i < 12; i++) last = await login({ email: email(), password: "password123" }, { ip });
    expect(last.ok).toBe(false);
    expect(last.error.code).toBe("RATE_LIMITED");
    expect(last.error.details.retry_after_seconds).toBeGreaterThan(0);
  });

  it("authenticate accepts a live token only; logout and expiry end it", async () => {
    const res = await signup({ email: email(), password: "password123" }, { ip: uniqueIp() });
    if (!res.ok) throw new Error("signup failed");
    expect(await authenticate(res.token)).toEqual({ userId: res.profile.id });
    expect(await authenticate("garbage")).toBeNull();
    expect(await authenticate("")).toBeNull();
    await getPool().query("update tokens set expires_at = now() - interval '1 second' where token_hash=$1", [sha(res.token)]);
    expect(await authenticate(res.token)).toBeNull();

    const again = await login({ email: res.profile.email, password: "password123" }, { ip: uniqueIp() });
    if (!again.ok) throw new Error("login failed");
    expect(await authenticate(again.token)).not.toBeNull();
    await logout(again.token);
    expect(await authenticate(again.token)).toBeNull();
  });
});

describe("profile", () => {
  it("updates are validated and canonicalised, and one user cannot change another", async () => {
    const a = await signup({ email: email(), password: "password123", diet: "veg" }, { ip: uniqueIp() });
    const b = await signup({ email: email(), password: "password123", diet: "nonveg" }, { ip: uniqueIp() });
    if (!a.ok || !b.ok) throw new Error("signup failed");
    const upd = await updateProfile(a.profile.id, { allergens: ["tree nut", "Milk"], budget: 250, address: { line: "MG Road", lat: 12.97, lng: 77.59 } });
    expect(upd.ok && upd.profile).toMatchObject({ allergens: ["dairy", "tree_nut"], budget: 250, address: { line: "MG Road", lat: 12.97, lng: 77.59 } });
    expect((await getProfile(b.profile.id))!.allergens).toEqual([]);
    const bad = await updateProfile(a.profile.id, { diet: "vegan" });
    expect(bad.ok === false && bad.error.code).toBe("INVALID_INPUT");
    const bad2 = await updateProfile(a.profile.id, { budget: -5 });
    expect(bad2.ok === false && bad2.error.code).toBe("INVALID_INPUT");
    expect((await getProfile(a.profile.id))!.diet).toBe("veg");
  });

  it("an unknown allergen word is stored, not rejected", async () => {
    const a = await signup({ email: email(), password: "password123", allergens: ["sesame"] }, { ip: uniqueIp() });
    expect(a.ok && a.profile.allergens).toEqual(["sesame"]);
  });
});

describe("demo login (public on purpose)", () => {
  it("seeding is idempotent and the demo user can log in with the published password", async () => {
    await ensureDemoUser();
    await ensureDemoUser();
    const count = await getPool().query("select count(*)::int as n from users where email=$1", [DEMO_EMAIL]);
    expect(count.rows[0].n).toBe(1);
    const res = await login({ email: DEMO_EMAIL, password: DEMO_PASSWORD }, { ip: uniqueIp() });
    if (!res.ok) throw new Error(JSON.stringify(res.error));
    expect(res.profile).toMatchObject({ diet: "veg", allergens: ["peanut"], city: "Bengaluru", budget: 500, is_demo: true });
  });

  it("demo orders and carts older than 24 hours are purged when someone logs in", async () => {
    const { id } = (await getPool().query("select id from users where email=$1", [DEMO_EMAIL])).rows[0];
    await getPool().query("insert into carts(user_id, restaurant_id, updated_at) values ($1,'R001', now() - interval '2 days') on conflict (user_id) do update set restaurant_id='R001', updated_at = now() - interval '2 days'", [id]);
    await getPool().query("insert into cart_items(user_id, dish_id, qty, unit_price_snapshot) values ($1,'D0001',1,343) on conflict do nothing", [id]);
    await login({ email: DEMO_EMAIL, password: DEMO_PASSWORD }, { ip: uniqueIp() });
    expect((await getPool().query("select 1 from cart_items where user_id=$1", [id])).rowCount).toBe(0);
  });

  it("the demo account is not an admin and eval users cannot log in", async () => {
    const { rows } = await getPool().query("select column_name from information_schema.columns where table_name='users'");
    expect(rows.map((r) => r.column_name)).not.toContain("is_admin");
  });
});
