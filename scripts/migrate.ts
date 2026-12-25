// Creates the tables (safe to run again). Usage: npm run db:migrate
// Uses DATABASE_URL from .env, so it changes whichever database that points at. You run this yourself.
import { closePool, getPool } from "../src/db/client";
import { applySchema } from "../src/db/schema";

if (!process.env.DATABASE_URL) {
  console.error("DATABASE_URL is not set. Put it in .env first.");
  process.exit(1);
}
const host = new URL(process.env.DATABASE_URL).hostname;
await applySchema(getPool());
const { rows } = await getPool().query("select count(*)::int as n from information_schema.tables where table_schema='public'");
console.log(`Schema applied on ${host}. Tables in database: ${rows[0].n}`);
await closePool();
