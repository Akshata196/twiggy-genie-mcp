# Decisions and trade-offs

Newest phase last. Numbers marked **measured** come from a real run; anything else is an estimate.

## Phase 0

### Verified by installing and reading (not from memory)
| Question | Answer (installed version) |
|---|---|
| MCP TypeScript SDK | `@modelcontextprotocol/sdk` 1.32.3 (stable v1.x). |
| Fetch-based transport for a Next route? | Yes. `WebStandardStreamableHTTPServerTransport` (`server/webStandardStreamableHttp.js`) has `handleRequest(Request): Promise<Response>`. No `mcp-handler` adapter needed. |
| Stateless mode | `sessionIdGenerator: undefined`. We also set `enableJsonResponse: true` so replies are plain JSON. A new server and transport are built per request. |
| Server `instructions` | Second argument of `new McpServer(info, { instructions })`. Test confirms it is in the `initialize` result, and the SDK client reads it back. |
| AI SDK | `ai` 7.1.20, `@ai-sdk/mcp` 2.0.122. Client is `createMCPClient({ transport: { type: "http", url, headers } })`, then `await client.tools()`. Step cap is `stopWhen: isStepCount(n)` (not `stepCountIs`). Checked against `node_modules/ai/docs`. |
| Neon driver | `@neondatabase/serverless` 1.2.2. `neon()` for single queries, `Pool` for transactions. |
| Vitest | 5.1.2. Gotcha: setting `test.include` in `vitest.config.ts` made every test file fail with "failed to find the runner". Removed it; the default glob finds `tests/**`. |

- **Unexplained flake:** vitest failed with "failed to find the runner" on 3 runs (while editing files), then passed 9 runs in a row, including after `touch`. Cause not found. If it recurs, re-run and note it here.

### Choices
- Plain handler in `src/mcp/handler.ts` (Origin check, bearer check, transport). The Next route file only re-exports it, so tests call the handler directly.
- Phase 0 auth is one dev token from `MCP_DEV_TOKEN`, compared in constant time. Phase 2 replaces it with the hashed token table.
- Origin rule exactly as PLAN 2.7: no Origin allowed; own origin, `localhost`/`127.0.0.1` any port, and `MCP_ALLOWED_ORIGINS` allowed; anything else 403.
- `/api/health` never touches the DB.
- `/api/dbprobe` is a temporary token-protected route to measure DB latency from the deployed function. **It must be deleted before Phase 0 closes** (not "sometime in Phase 2"). Checklist item: after the live round trip is measured, remove `src/app/api/dbprobe` and redeploy.

### Quota gate (PENDING: needs your keys)
Estimates from PLAN 2.1 vs measured. Fill the "measured" column after running `scripts/quota-probe.mjs`.

| Provider / model | Requests per minute | Requests per day | Tokens per minute | Tokens per day | Measured |
|---|---|---|---|---|---|
| Gemini (model: TBD) | est. unknown | est. 20-250 | TBD | TBD | not run |
| Groq (model: TBD) | est. ~30 | est. ~1,000 | TBD | est. ~200k | not run |
| OpenRouter free (model: TBD) | est. ~20 | est. 50 (1,000 with $10 credit) | TBD | TBD | not run |

Need (PLAN 2.1): about 600 requests/day or 1.5M tokens/day combined. Verdict: **not yet decided**.

### Region (PENDING: needs your Neon and Vercel accounts)
Neon region, Vercel region and one measured DB round trip: not yet chosen.

## Phase 1: core domain (pure, no I/O)
- **Where the rules live:** `src/core/*`. `checkCart` in `guardrails.ts` is the single place for cart rules. It reads prices, open status, diet and allergens from the catalog and ignores anything a caller sends except dish id and quantity.
- **`constraints.ts` is an extra file** (not in the PLAN file list). Merging profile, saved cart constraints and the request is its own job, and `checkCart` and the P3 services both need it.
- **`words.ts`** holds the one whole-word splitter used by allergen and diet name checks. "Eggplant" does not imply egg; "Prawns" does imply prawn.
- **`checkCart` returns a result object**, not only `Violation[]`: `violations`, `warnings`, `effective` constraints, priced `lines`, totals, ETA, location and `second_confirm_reasons`. P3 needs all of them to build `view_cart` and `preview_order`, so they are computed once.
- **Env flags stay out of core.** `enforceHours` and `strictProfileBudget` are options; the service layer will read `ENFORCE_HOURS` and `STRICT_PROFILE_BUDGET` and pass them in.
- **Hours** use a fixed +5:30 offset, not `Intl`, because India has no daylight saving and the code is shorter to explain.
- **Diet name quarantine:** a `veg` row with a meat word becomes nonveg, with an egg word becomes egg. Data has 0 hits today, so this only protects against hidden data.
- **Allergen conflicts** produce one violation per dish listing every allergen and its source (`listed in data`, `name suggests X`, `no allergen data for this dish`).
- **`fish` and other non-vocabulary allergens** (sesame) are checked by dish name only, and every check carries a `NO_ALLERGEN_DATA` warning. I added a `sesame` name keyword so that path is testable.
- **`rasmalai` added to the dairy keywords** (it is a single word, so `malai` would not match it). It is already tagged dairy in the data, so it changes nothing today.
- **`tsx` added as a dev dependency** to run `scripts/audit-data.ts` (`npm run audit:data`).
- **Test runner note:** use `npm test`. Plain `npx vitest` failed to find the runner in this shell while `npm test` worked.

### Audit review (name adds an allergen the tags miss)
`npm run audit:data` lists exactly 2 base dishes:
- **Bhel Puri** adds gluten (tags only peanut), 64 rows, 15 restaurants. Real: puri is made from wheat flour and the sibling "Pani Puri" is tagged gluten in the data. Keep.
- **Fish Fry** adds fish (no tags), 93 rows, 15 restaurants. Real: a fish allergy cannot be expressed in the data. Keep.
- **Marked false positives by me: none.** *(Akshata to confirm this review.)*
- Dishes the keywords do not catch, noted for honesty: Rogan Josh (yoghurt in reality, no dairy tag in data).

## Phase 2: database, auth, commerce services, simulator, REST
**Status: `npm test` 470/470 and the local flow (22/22 checks) pass against the Neon TEST branch. Not yet verified: the real database and the live URL (you run `db:migrate`, deploy, `check:flow`).**

### How to create the Neon test branch (you do this; I never touch your account)
Menu names are from my memory of the Neon console and may differ slightly. I could not check them.
1. Open https://console.neon.tech and open your Twiggy project.
2. Left sidebar: **Branches**, then **Create branch** (top right).
3. Name it `test`. Parent branch: `main` (or whatever your production branch is called). Leave "Current data" selected. Create it.
4. Open the new `test` branch, click **Connect**. In the dialog choose branch `test`, the same database (usually `neondb`) and role, then copy the connection string.
5. Put it in `.env` on its own line, **different from DATABASE_URL**: `TEST_DATABASE_URL=postgresql://...` (paste it into the file, not into chat).
6. Check: the host in TEST_DATABASE_URL starts with a different `ep-...` name than DATABASE_URL.
7. CLI alternative if you use `neonctl`: `neonctl branches create --name test` and `neonctl connection-string test`. Check the flags with `neonctl --help`.

The test guard (`tests/db/guard.ts`, tested in `tests/db/guard.test.ts`) refuses to run any database test if `TEST_DATABASE_URL` is missing or points at the same database as `DATABASE_URL` (same host and database name, even if the URL is written differently, for example with `-pooler`). A DB test that forgets to call the guard has no `DATABASE_URL` at all, so it fails instead of touching production. Tests use fresh random users and never truncate tables, so test files can run in parallel on one branch.

### Choices
- **Tables use `text` plus `check` constraints, not Postgres enums.** The schema file can be run any number of times (`create table if not exists`), and an advisory lock stops two processes creating tables at the same moment (parallel tests, parallel deploys).
- **`src/services/*` return `{ok:true, ...}` or `{ok:false, error}`** with the same error envelope (`code`, `message`, `what_to_do`, `details`) that P3 will give to MCP. REST turns the code into an HTTP status in one table (`src/app/api/_lib/http.ts`).
- **Thirteen error codes added to `core/errors.ts`** (INVALID_INPUT, UNAUTHORIZED, INVALID_CREDENTIALS, EMAIL_TAKEN, RATE_LIMITED, RESTAURANT_NOT_FOUND, EMPTY_CART, CONFIRMATION_UNKNOWN/EXPIRED/CART_CHANGED, SECOND_CONFIRMATION_REQUIRED, ORDER_NOT_FOUND, CANNOT_CANCEL_NOW). The existing test already checks every code has a `what_to_do`.
- **`core/location.ts` is new.** The location rule (profile address, else city centroid) was inside `checkCart`; search needed the same rule, so I moved it into one function and `checkCart` now calls it. The 301 Phase 1 tests still pass.
- **Search is a pure function** (`services/search.ts`, profile passed in) so its dish-level tests need no database. `services/browse.ts` loads the profile and calls it. Dish and allergen safety uses the same `allergenConflicts` and `dietBlockReason` that `checkCart` uses, and request filters go through `mergeConstraints`.
- **Preview and place are built in Phase 2, not Phase 3.** The Phase 2 acceptance flow is "... cart, preview, place, track", so `services/orders.ts` already holds the full confirmation logic (single use, bound to user and cart hash, 10 minutes, second confirmation, idempotent replay). Phase 3 adds the 8 MCP tools on top and the exhaustive MCP-only tests. I wrote service-level tests for the core cases now so the logic is not untested in the meantime.
- **Place order locks the cart row first, then the confirmation row,** in the same order as preview, so they cannot deadlock. Ten parallel calls queue on the cart lock; the first places the order and the rest find the id CONSUMED and return it with `idempotent_replay:true`.
- **Confirmation errors:** unknown, someone else's and missing ids all give the identical `CONFIRMATION_UNKNOWN` message (no id leak). A SUPERSEDED id and a hash mismatch both give `CONFIRMATION_CART_CHANGED`. A used id returns the existing order instead of an error, so `ALREADY_USED` and `WRONG_USER` from the plan are not separate codes.
- **Second-confirmation reasons at place time** are the union of the ones stored at preview and the ones recomputed now, so a profile budget lowered after preview still triggers it. The first `place_order` for such an id only records `second_confirm_prompted_at` and prompts, even if it already carries the right `confirm_total`.
- **Status never goes backwards.** `statusNow` takes the later of the clock-derived stage and the stored one, so a read with an earlier clock cannot undo a stage. Each read inserts every stage reached into `order_events` with `ON CONFLICT DO NOTHING`, timestamped at `placed_at + offset`, so history is complete even after a long gap.
- **`/mcp` now authenticates with the token table.** The Phase 0 `MCP_DEV_TOKEN` path is gone (no shared secret to leak). `handleMcpRequest(req, authenticator)` takes the authenticator as an argument so the Phase 0 tests stay database-free; the Next route wraps the handler so Next's second argument is never mistaken for it. A login or eval token is a valid MCP bearer token.
- **`/api/dbprobe` is deleted** (the Phase 0 "must be deleted" item). The deployed copy goes away at the next deploy. `scripts/db-probe.mjs` stays.
- **Rate limits (Postgres counters, keys hold a hash of the IP, not the IP):** login 10 per 15 min per IP, signup 20 per hour per IP, eval token 120 per hour per IP (`EVAL_TOKEN_LIMIT_PER_IP_HOUR` can lower it, the tests use that) and 3,000 per day overall. Body cap 4 KB on every JSON route (413 above it). Vercel's `x-forwarded-for` is trusted for the IP.
- **Password hashing** is Node `scrypt` with its default cost (N=16384), 16-byte random salt, 64-byte key, `timingSafeEqual`. An unknown email still runs one scrypt against a dummy hash so timing does not reveal which emails exist.
- **Eval users** have no password hash, so they cannot log in. Users older than 48 h and old rate-limit rows are deleted when a new eval token is made (no cron on Hobby).
- **Demo user:** `npm run seed:demo`, password `twiggy-demo-2026` is public on purpose. Logging in as the demo user deletes its orders, confirmations and carts older than 24 h.
- **Not built (later phases):** MCP tools (P3), `conversations.ts` service (P4, the tables exist), `isClearYes` (P4), SSE tracking (P7).

- **`ws` added as a dependency** (plus `@types/ws`). Neon's `Pool` (needed for transactions) fails in Node with the built-in WebSocket, so `src/db/client.ts` sets `neonConfig.webSocketConstructor = ws`. See EVAL_FAILURES.
- **Local DNS problem on this machine:** the default resolver refuses `*.neon.tech` endpoint names (even your production host), while Google DNS resolves them. For my runs I used a throwaway preload in the scratchpad, not in the repo. If `npm test` fails for you with `ENOTFOUND ep-...neon.tech`, change your DNS (for example 8.8.8.8 or 1.1.1.1) or switch network. Vercel is not affected.
- **When a cart has several violations, the first one is returned** (allergen before closed-restaurant) and the rest are listed in `details.other_violations`.

### Known limits to remember
- `add_to_cart` aliases (`item_id`, `qty`, PLAN A7) are not accepted yet; they belong to the MCP tool schema in P3.
- Hours are advisory (`ENFORCE_HOURS` false), so search shows `open_now_by_hours` and `can_order` follows `is_open`.
- `saveCart` deletes and re-inserts all cart lines on each change (at most 50 lines); simple, and the cart row lock makes it safe.
