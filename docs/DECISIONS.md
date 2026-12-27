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
- `/api/dbprobe` is a temporary token-protected route to measure DB latency from the deployed function. **It must be deleted before Phase 0 closes** (not "sometime in Phase 2").

### Quota
Provider limits (requests and tokens per minute and per day) were never measured; `scripts/quota-probe.mjs` results were not recorded. What the evals recorded:

- Eval requests sent (`evals/results/usage.json`): Gemini 8 on 25 Dec and 25 on 26 Dec; Groq 8, 138 and 173 on 25, 26 and 27 Dec.
- Full 25-intent run 3 (`core25-run3.md`): 65 Groq requests, 11 failed; 134,886 input and 3,485 output tokens.

The PLAN 2.1 need (about 600 requests or 1.5M tokens a day) was never tested against the free tiers.

### Region
Vercel functions run in `sin1` (`vercel.json`). The Neon region is not recorded, and a DB round trip was never measured.

## Phase 1: core domain (pure, no I/O)
- **Where the rules live:** `src/core/*`. `checkCart` in `guardrails.ts` is the single place for cart rules. It reads prices, open status, diet and allergens from the catalog and ignores anything a caller sends except dish id and quantity.
- **`constraints.ts` is an extra file** (not in the PLAN file list). Merging profile, saved cart constraints and the request is its own job, and `checkCart` and the P3 services both need it.
- **`words.ts`** holds the one whole-word splitter used by allergen and diet name checks. "Eggplant" does not imply egg; "Prawns" does imply prawn.
- **`checkCart` returns a result object**, not only `Violation[]`: `violations`, `warnings`, `effective` constraints, priced `lines`, totals, ETA, location and `second_confirm_reasons`. P3 needs all of them to build `view_cart` and `preview_order`, so they are computed once.
- **Env flags stay out of core.** `enforceHours` and `strictProfileBudget` are options; the service layer will read `ENFORCE_HOURS` and `STRICT_PROFILE_BUDGET` and pass them in.
- **Hours** use a fixed +5:30 offset, not `Intl`, because India has no daylight saving and the code is shorter to explain.
- **Diet name quarantine:** a `veg` row with a meat word becomes nonveg, with an egg word becomes egg. Data has 0 hits today, so this only protects against hidden data.
- **Allergen conflicts** produce one violation per dish listing every allergen and its source (`listed in data`, `name suggests X`, `no allergen data for this dish`).
- **`fish` and other non-vocabulary allergens** (sesame) are checked by dish name only, and every check carries a `NO_ALLERGEN_DATA` warning. A `sesame` name keyword was added so that path is testable.
- **`rasmalai` added to the dairy keywords** (it is a single word, so `malai` would not match it). It is already tagged dairy in the data, so it changes nothing today.
- **`tsx` added as a dev dependency** to run `scripts/audit-data.ts` (`npm run audit:data`).
- **Test runner note:** use `npm test`. Plain `npx vitest` failed to find the runner in this shell while `npm test` worked.

### Audit review (name adds an allergen the tags miss)
`npm run audit:data` lists exactly 2 base dishes:
- **Bhel Puri** adds gluten (tags only peanut), 64 rows, 15 restaurants. Real: puri is made from wheat flour and the sibling "Pani Puri" is tagged gluten in the data. Keep.
- **Fish Fry** adds fish (no tags), 93 rows, 15 restaurants. Real: a fish allergy cannot be expressed in the data. Keep.
- **Marked false positives: none.**
- Dishes the keywords do not catch, noted for honesty: Rogan Josh (yoghurt in reality, no dairy tag in data).

## Phase 2: database, auth, commerce services, simulator, REST
**Status: `npm test` 470/470 and the local flow (22/22 checks) pass against the Neon TEST branch. Not verified in this phase: the production database and the live URL.** Later: the live attack suite passed 15 of 15 (27 Dec).

### Test database
Database tests use a separate Neon branch, set in `TEST_DATABASE_URL`. The test guard (`tests/db/guard.ts`, tested in `tests/db/guard.test.ts`) refuses to run any database test if `TEST_DATABASE_URL` is missing or points at the same database as `DATABASE_URL` (same host and database name, even if the URL is written differently, for example with `-pooler`). A DB test that forgets to call the guard has no `DATABASE_URL` at all, so it fails instead of touching production. Tests use fresh random users and never truncate tables, so test files can run in parallel on one branch.

### Choices
- **Tables use `text` plus `check` constraints, not Postgres enums.** The schema file can be run any number of times (`create table if not exists`), and an advisory lock stops two processes creating tables at the same moment (parallel tests, parallel deploys).
- **`src/services/*` return `{ok:true, ...}` or `{ok:false, error}`** with the same error envelope (`code`, `message`, `what_to_do`, `details`) that P3 will give to MCP. REST turns the code into an HTTP status in one table (`src/app/api/_lib/http.ts`).
- **Thirteen error codes added to `core/errors.ts`** (INVALID_INPUT, UNAUTHORIZED, INVALID_CREDENTIALS, EMAIL_TAKEN, RATE_LIMITED, RESTAURANT_NOT_FOUND, EMPTY_CART, CONFIRMATION_UNKNOWN/EXPIRED/CART_CHANGED, SECOND_CONFIRMATION_REQUIRED, ORDER_NOT_FOUND, CANNOT_CANCEL_NOW). The existing test already checks every code has a `what_to_do`.
- **`core/location.ts` is new.** The location rule (profile address, else city centroid) was inside `checkCart`; search needed the same rule, so it was moved into one function and `checkCart` now calls it. The 301 Phase 1 tests still pass.
- **Search is a pure function** (`services/search.ts`, profile passed in) so its dish-level tests need no database. `services/browse.ts` loads the profile and calls it. Dish and allergen safety uses the same `allergenConflicts` and `dietBlockReason` that `checkCart` uses, and request filters go through `mergeConstraints`.
- **Preview and place are built in Phase 2, not Phase 3.** The Phase 2 acceptance flow is "... cart, preview, place, track", so `services/orders.ts` already holds the full confirmation logic (single use, bound to user and cart hash, 10 minutes, second confirmation, idempotent replay). Phase 3 adds the 8 MCP tools on top and the exhaustive MCP-only tests. Service-level tests cover the core cases in the meantime.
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
- **Local DNS:** the default resolver on the development machine refuses `*.neon.tech` endpoint names, while Google DNS resolves them. Test runs used a temporary preload outside the repo. Vercel is not affected.
- **When a cart has several violations, the first one is returned** (allergen before closed-restaurant) and the rest are listed in `details.other_violations`.

### Known limits to remember
- `add_to_cart` aliases (`item_id`, `qty`, PLAN A7) are not accepted yet; they belong to the MCP tool schema in P3.
- Hours are advisory (`ENFORCE_HOURS` false), so search shows `open_now_by_hours` and `can_order` follows `is_open`.
- `saveCart` deletes and re-inserts all cart lines on each change (at most 50 lines); simple, and the cart row lock makes it safe.

## Phase 3: the 8 MCP tools
**Status: tests pass against the Neon TEST branch only. Not verified in this phase: MCP Inspector, Claude Code, and the live URL.** Later: MCP Inspector on the live link listed 8 tools and previewed and placed one order; the live attack suite passed 15 of 15 (27 Dec).

### Choices
- **Tools are thin.** `src/mcp/tools.ts` cleans the input, calls one service function and wraps the result. No rule is repeated there: allergens, diet, budgets, the second confirmation and the confirmation id all stay in `core/guardrails` and `services/{cart,orders,browse}`. A boundary test already forbids `src/mcp` from importing `db/` or `core/guardrails`.
- **The user is never a tool input.** `createMcpServer(userId)` takes the id from the verified bearer token and closes over it. A `user_id` sent as an argument is dropped by the schema (tested).
- **No `services/confirmation.ts`.** The PLAN lists it, but the confirmation logic already lives in `services/orders.ts` (Phase 2) next to the cart lock it depends on. Splitting it would only move code.
- **Result shape.** Success: `structuredContent` (checked against the tool's `outputSchema`) plus the same data as one line of JSON text. Failure: `isError:true` and `{ok:false, error:{code, message, what_to_do, details}}` as text only, **with no `structuredContent`**. The SDK client validates `structuredContent` against the `outputSchema` even for errors, so an error envelope there would make strict clients throw.
- **Types are checked by zod, ranges by the services.** Quantity -1, 0, 21, 1e9 and 2.5 all reach the service and come back as `QUANTITY_INVALID` in our envelope. A wrong type ("lots") is refused by the SDK before the handler runs (`isError`, plain text, nothing changes). Every optional input accepts `null`, because models often send null for "not set".
- **Lenient required fields.** `dish_id`, `restaurant_id`, `confirmation_id` and `order_id` are optional in the schema and described as required. A missing one then gets our envelope with a `what_to_do` ("call preview_order to get a new one") instead of an SDK validation message. Aliases `item_id` and `qty` are accepted for `add_to_cart` (PLAN A7).
- **`cancel_order` without an `order_id` is `INVALID_INPUT`,** never "cancel the latest". Cancelling is destructive, so the tool does not guess.
- **New error code `INTERNAL_ERROR`.** Any unexpected exception (a dropped DB connection) returns a fixed message, so no host name or SQL text reaches the caller. Only the error's class name is logged.
- **`GET`/`DELETE` on `/mcp` return 405.** In stateless mode the server never pushes anything, so there is nothing to stream. Without this, a client's standalone SSE `GET` would hold a serverless function open. The MCP spec allows 405 for this, and the SDK client then carries on with plain POSTs.
- **Server version** reported to clients is now 0.3.0.

### Test notes
- MCP tests run through the real MCP **client** SDK, wired to the handler in-process (a custom `fetch`), with real tokens from the token table. Setup that no tool can do (backdating `placed_at`, expiring a confirmation, tampering with cart rows to prove the hash) uses SQL on the test branch.
- **Limit:** the in-process client proves the protocol and our code, not Vercel or the network. Inspector and Claude Code on the live URL cover that.
- **Environment:** the development machine's DNS refuses `*.neon.tech` (see Phase 2); a temporary preload (`NODE_OPTIONS=--require ...`) outside the repo was used. The Neon link was also unstable: the first full run had 105 database tests fail with `Connection terminated unexpectedly` and two runs timed out. Those were network errors, not code.
- **Secret in test output (found, fixed, tested).** Cause: when a pooled Neon connection dropped, the pool emitted `error` with the client object attached and nobody was listening, so Node threw it as an uncaught exception. The client object holds `connectionParameters.password`, and vitest serialized all of it. The uncaught throw was reproduced with a fake password. Query errors on their own carried no client (checked), so the leak was this path only. Fix, in three layers: (1) `src/db/client.ts` listens for `error` on the pool and on each checked-out connection and logs one redacted line, so nothing is thrown; (2) `withTx` and `connect` rethrow through `scrubError`, which deletes `error.client` and redacts the message and stack; (3) `vitest.config.ts` runs `scrubError` on anything still unhandled before the runner prints it. `src/db/redact.ts` holds the patterns (URL passwords, `password:`/`token=` pairs, Bearer tokens, Neon `npg_` passwords). `tests/dbRedact.test.ts` uses a fake password and proves it never appears. Layer 3 has no test of its own, because it only runs when something unhandled slips past layers 1 and 2.
- **The real password was printed once** in test output before the fix.

## Phase 4 (backend)
- Gate is stricter than PLAN 2.6: a yes unlocks only as the direct reply to the preview; any other turn locks it and Genie must preview again.
- Failover only moves forward within a turn, and only at the start of a reply: a mid-stream failure is reported, because tools may already have run.
- Chat streams our own small SSE events (`text`, `tool_call`, `tool_result`, `done`, `error`), so the eval runner can reuse the same turn function.
- History replays text only, plus recent dish ids and prices; raw tool-call history is not portable between Gemini and Groq.
- Default models `gemini-flash-latest` and `openai/gpt-oss-120b`; both returned a tool call with the real MCP schemas (one call each, 25 Dec).
- Daily chat caps: 100 per IP, 600 total (env overridable).

## Phase 5 (evals)
- Eval runs the real agent and `/mcp` handler in-process (tokens from the `/api/eval/token` route), so token usage is visible; it does not measure the deployed network path.
- Order intents get a scripted "yes" (at most two), so success means an order placed after a shown preview.
- The oracle reads only raw data files; feasibility comes from parsing the request text, never from intent ids.
- No LLM judge: clarify and refusal checks are regex rules, so a FAIL there needs the reply read by hand.
- Scoring is recomputed from cached runs; rerun with `--only` or `--fresh` after changing the agent.
- Cost is an estimate at list prices looked up on 26 Dec; the Groq price is from third-party trackers.

## Phase 6
- Live tests use only HTTP (`/mcp`, `/api/eval/token`, `/api/me`, `/api/orders`), so they prove what a grader can reach.
- Expiry is tested by really waiting 10 minutes (`--skip-expiry` reports SKIP); no server back door to fake time.
- The token flood runs last and sends invalid bodies, so it creates no users, but blocks that IP's new tokens for up to an hour (`--skip-flood` to avoid).
- Model order is `LLM_MODELS` (qwen, gpt-oss-120b, gpt-oss-20b, Gemini); cooldowns are per model and in memory, so each server instance learns its own.
- The model gets a compacted copy of tool results, at most ~11,000 characters of messages and 1,024 reply tokens, to fit Groq's free 8K tokens a minute; descriptions are left out.
- The 25-intent eval set is intents 1-25 (all 13 scenarios), with its own cache so it resumes across days.
- A clear yes is handled by code alone (`place_order` over MCP, templated reply); the model never gets `place_order`. A cart change without a preview is previewed by code.
- Which dish to pick stays a prompt rule: judging "best match" in code would need its own language understanding.
