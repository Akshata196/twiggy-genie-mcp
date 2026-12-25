// Safety guard for every database test. Database tests delete and create rows, so they may only
// run on a separate Neon branch given in TEST_DATABASE_URL, never on the real DATABASE_URL.

const HOW_TO =
  "Create a Neon branch for tests (Neon console > your project > Branches > Create branch, parent: main), " +
  "copy ITS connection string into .env as TEST_DATABASE_URL. Steps: docs/DECISIONS.md, Phase 2.";

/** Host and database name, with Neon's "-pooler" suffix removed so pooled and direct URLs compare equal. */
function identity(url: string): string {
  const u = new URL(url);
  return `${u.hostname.replace("-pooler", "")}${u.pathname}`;
}

/** Returns the test database URL, or throws. Pure: takes the environment as an argument. */
export function checkTestDatabaseEnv(env: Record<string, string | undefined>): string {
  const test = env.TEST_DATABASE_URL?.trim();
  if (!test) throw new Error(`TEST_DATABASE_URL is not set, so database tests refuse to run. ${HOW_TO}`);
  let testId: string;
  try {
    testId = identity(test);
  } catch {
    throw new Error("TEST_DATABASE_URL is not a valid connection URL, so database tests refuse to run.");
  }
  const prod = env.DATABASE_URL?.trim();
  if (prod) {
    let same = prod === test;
    try {
      same = same || identity(prod) === testId;
    } catch {
      // DATABASE_URL is not parseable; the string comparison above already ran.
    }
    if (same) {
      throw new Error(`TEST_DATABASE_URL points at the same database as DATABASE_URL, so database tests refuse to run. ${HOW_TO}`);
    }
  }
  return test;
}
