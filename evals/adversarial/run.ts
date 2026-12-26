import { liveApi } from "./client";
import { pick, safe } from "./data";
import { TESTS, type Expiring } from "./tests";

// npm run adversarial -- --url https://your-app.vercel.app [--skip-expiry] [--skip-flood]
// Scripted, LLM-free attacks on a running deployment. One PASS/FAIL line per test.

const args = process.argv.slice(2);
const url = args.includes("--url") ? args[args.indexOf("--url") + 1] : process.env.LIVE_URL;
if (!url) {
  console.error("Usage: npm run adversarial -- --url <app url> [--skip-expiry] [--skip-flood]");
  process.exit(2);
}

const api = liveApi(url, { skipFlood: args.includes("--skip-flood") });

/** Made before the other tests so most of its 10 minutes pass while they run. */
async function previewToExpire(): Promise<Expiring> {
  const user = await api.user();
  await user.ok("add_to_cart", { dish_id: pick(safe, "safe dish").id });
  const { confirmation_id, expires_at } = await user.ok("preview_order");
  return { user, confirmation_id, expires_at };
}

const expiring = args.includes("--skip-expiry") ? undefined : previewToExpire();
expiring?.catch(() => {}); // reported by the test that awaits it

let passed = 0;
let failed = 0;
let skipped = 0;
for (const [i, test] of TESTS.entries()) {
  const label = `${String(i + 1).padStart(2, "0")} ${test.name}`;
  if (test.flag && args.includes(test.flag)) {
    skipped++;
    console.log(`SKIP ${label}`);
    continue;
  }
  try {
    await test.run({ api, expiring: () => expiring! });
    passed++;
    console.log(`PASS ${label}${api.skipFlood && i === TESTS.length - 1 ? " (flood NOT run)" : ""}`);
  } catch (err) {
    failed++;
    console.log(`FAIL ${label}: ${err instanceof Error ? err.message : String(err)}`);
  }
}

await api.close();
console.log(`\n${passed} passed, ${failed} failed, ${skipped} skipped of ${TESTS.length}`);
process.exit(failed > 0 ? 1 : 0);
