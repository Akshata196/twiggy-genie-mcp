import { checkTestDatabaseEnv } from "./guard";
import { closePool, getPool } from "../../src/db/client";
import { applySchema } from "../../src/db/schema";

let ready: Promise<void> | undefined;

/**
 * Call in beforeAll of every database test file. It refuses to continue unless TEST_DATABASE_URL
 * is a different database from DATABASE_URL. Only then does it point the app's DATABASE_URL at the
 * test branch and create the tables. A test that skips this has no DATABASE_URL at all, so it
 * fails instead of touching the real database.
 */
export function useTestDatabase(): Promise<void> {
  ready ??= (async () => {
    try {
      process.loadEnvFile(".env"); // does not override variables that are already set
    } catch {
      // no .env file: the guard below will complain if TEST_DATABASE_URL is missing
    }
    const testUrl = checkTestDatabaseEnv(process.env);
    process.env.DATABASE_URL = testUrl;
    await applySchema(getPool());
  })();
  return ready;
}

export async function closeTestDatabase(): Promise<void> {
  await closePool();
}
