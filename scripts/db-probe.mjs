// Phase 0 DB probe. Usage: node --env-file=.env scripts/db-probe.mjs
// Prints the Neon region from the host name, 5 round trips, and a transaction test.
import { neon, Pool } from "@neondatabase/serverless";

const url = process.env.DATABASE_URL;
if (!url) { console.error("DATABASE_URL is empty in .env"); process.exit(1); }
console.log("host region hint:", new URL(url).hostname.split(".").slice(1, 3).join("."));

const sql = neon(url);
for (let i = 1; i <= 5; i++) {
  const s = performance.now();
  await sql`select 1`;
  console.log(`round trip #${i}: ${(performance.now() - s).toFixed(0)} ms${i === 1 ? " (may include Neon resume)" : ""}`);
}

const pool = new Pool({ connectionString: url });
const c = await pool.connect();
try {
  await c.query("begin");
  await c.query("create temp table probe(x int) on commit drop");
  await c.query("insert into probe values (1)");
  const { rows } = await c.query("select count(*)::int as n from probe");
  await c.query("commit");
  console.log("transaction (Pool, BEGIN/COMMIT) ok, rows:", rows[0].n);
} finally { c.release(); await pool.end(); }
