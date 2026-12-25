// Creates (or resets) the public demo user. Safe to run many times. Usage: npm run seed:demo
// The demo password is public on purpose (see PLAN 2.7), so this prints it.
import { closePool } from "../src/db/client";
import { DEMO_EMAIL, DEMO_PASSWORD, ensureDemoUser } from "../src/services/auth";

if (!process.env.DATABASE_URL) {
  console.error("DATABASE_URL is not set. Put it in .env first.");
  process.exit(1);
}
await ensureDemoUser();
console.log(`Demo user ready: ${DEMO_EMAIL} / ${DEMO_PASSWORD} (veg, peanut allergy, Bengaluru, budget 500)`);
await closePool();
