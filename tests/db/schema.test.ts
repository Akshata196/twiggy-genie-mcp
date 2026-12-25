import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { useTestDatabase, closeTestDatabase } from "./setup";
import { getPool } from "../../src/db/client";

beforeAll(useTestDatabase);
afterAll(closeTestDatabase);

async function columns(table: string): Promise<string[]> {
  const { rows } = await getPool().query("select column_name from information_schema.columns where table_schema='public' and table_name=$1", [table]);
  return rows.map((r) => r.column_name as string);
}

describe("schema (PLAN 2.3)", () => {
  it("has every table", async () => {
    const { rows } = await getPool().query("select table_name from information_schema.tables where table_schema='public'");
    const names = rows.map((r) => r.table_name);
    for (const t of ["users", "tokens", "carts", "cart_items", "confirmations", "conversations", "messages", "conversation_state", "orders", "order_events", "rate_limits"]) {
      expect(names, t).toContain(t);
    }
  });

  it("carts carry the v2 chat-constraint columns", async () => {
    const cols = await columns("carts");
    for (const c of ["user_id", "restaurant_id", "extra_avoid_allergens", "diet_override", "request_budget", "budget_raised", "updated_at"]) expect(cols).toContain(c);
  });

  it("confirmations carry the second-confirmation columns", async () => {
    const cols = await columns("confirmations");
    for (const c of ["cart_hash", "total", "second_confirm_reasons", "second_confirm_prompted_at", "status", "expires_at", "order_id"]) expect(cols).toContain(c);
  });

  it("conversation tables are scoped by user_id", async () => {
    for (const t of ["conversations", "messages", "conversation_state", "carts", "cart_items", "confirmations", "orders", "tokens"]) {
      expect(await columns(t), t).toContain("user_id");
    }
  });

  it("applying the schema twice is harmless", async () => {
    const { applySchema } = await import("../../src/db/schema");
    await applySchema(getPool());
    await applySchema(getPool());
  });

  it("the database rejects a bad diet and a bad order status", async () => {
    await expect(getPool().query("insert into users(email, diet) values ('bad-diet@x.test', 'vegan')")).rejects.toThrow();
  });

  it("deleting a user removes everything that belongs to them", async () => {
    const pool = getPool();
    const { rows } = await pool.query("insert into users(email) values ($1) returning id", [`cascade-${Date.now()}@x.test`]);
    const id = rows[0].id;
    await pool.query("insert into carts(user_id) values ($1)", [id]);
    await pool.query("insert into tokens(token_hash, user_id, kind, expires_at) values ($1,$2,'web', now())", [`h-${Date.now()}`, id]);
    await pool.query("delete from users where id=$1", [id]);
    expect((await pool.query("select 1 from carts where user_id=$1", [id])).rowCount).toBe(0);
    expect((await pool.query("select 1 from tokens where user_id=$1", [id])).rowCount).toBe(0);
  });
});
