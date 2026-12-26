# Eval failures

Real failures only: symptom, root cause, fix, before/after numbers. No entries yet (evals start in Phase 4/5).

## Phase 1
No agent evals yet. Test-writing mistakes caught while running (not product failures):
- I assumed a dish priced exactly ₹200 existed for the "exactly ₹2,000" test. Data check: the only price that divides 2,000 with quantity ≤ 20 is ₹100. Test changed to ₹100 × 20; I also assumed dishes priced ₹101-103 existed (there are none), so the "over 2,000" case uses any dish above ₹100 × 20.

## Phase 2
No agent evals yet. Real failures found by running the Phase 2 tests against the Neon test branch:

### 1. Every database test failed at connect (code bug)
- **Symptom:** 8 of 8 database test files failed in `beforeAll` with an empty `ErrorEvent` / `TypeError` from `undici ... onSocketClose` while opening `wss://ep-.../v2`.
- **Cause:** Neon's `Pool` talks over a WebSocket. Node's built-in WebSocket (undici) closes the handshake, so the driver never connects. Transactions (place order, cart edits) need `Pool`.
- **Fix:** install `ws` and set `neonConfig.webSocketConstructor = ws` in `src/db/client.ts`.
- **Before / after:** 8 failed files, 113 tests skipped, 357 passed / all connected, 470 passed.

### 2. `ENOTFOUND ep-....neon.tech` (environment, not code)
- **Symptom:** after fix 1, `getaddrinfo ENOTFOUND` for both the test and the production host.
- **Cause:** this machine's default DNS server answers "Query refused" for Neon endpoint names; `nslookup ... 8.8.8.8` resolves them. `console.neon.tech` resolves normally.
- **Handling:** no repo change. I ran with a scratchpad preload that resolves `*.neon.tech` through Google DNS. You can change your DNS instead.

### 3. Four wrong test premises (my tests were wrong, the code was right; fixed in the tests, assertions not weakened)
- *Diet test:* I added a non-Jain dish, then tightened to `jain`. The code correctly refused (tightening cannot leave an unsafe dish in the cart). The test now starts with a Jain-safe dish.
- *REST end-to-end:* 2 of a ₹300 dish is over the ₹500 profile budget, so the second confirmation correctly appeared (409). The test now orders 1.
- *REST closed restaurant:* the first R013 dish also contains peanut, so `ALLERGEN_CONFLICT` was reported before `RESTAURANT_CLOSED`. The test and `check:flow` now use an R013 dish that is safe for the user.
- *Planted confirmation id:* a fixed id collided with the row left by the previous run (`duplicate key`). The id now includes the user id.
- Before / after: 3 failed of 470, then 1 failed of 470, then 470 of 470 twice in a row.

## Phase 3
No agent evals yet. Real failures found while running the MCP tests (all were in my tests, not the product):
- **Shellfish sweep, 0 dishes:** I picked Bengaluru for every allergen, but Bengaluru has no shellfish dishes (PLAN 1.2 #13 says Prawn Curry is missing there). The test now uses the first city that has dishes with that allergen. Before: 1 failed; after: passes.
- **Track history order:** I backdated `placed_at` but not the stored `PLACED` event, so the event timestamps were out of order and the history list was shuffled. The helper now moves both, as real elapsed time would.
- **Timeout:** the intent-5 test makes about 12 calls in a row to Neon and took over 30 s on this link. Per-test timeout raised to 120 s. No logic change.
- **Environment (not code):** `ENOTFOUND` on the Neon host and "Connection terminated unexpectedly" in the first runs, 105 of 470 database tests failing at baseline. Fixed by resolving `*.neon.tech` through Google DNS in a scratchpad preload. Before: 365 passed / 105 failed (baseline); after: see the hand-off.

### Credential in test output (code bug, fixed)
- **Symptom:** a failing database run printed `Serialized Error: { client: { ... password: '...' } }`.
- **Cause:** no `error` listener on the pg pool, so a dropped connection was thrown uncaught with the client object attached.
- **Fix:** listeners plus `scrubError`/`redactSecrets` (DECISIONS, Phase 3). Reproduced first with a fake password: the pool event threw uncaught; after the fix it logs one redacted line and does not throw.
- **Before / after:** reproduction "pool error threw uncaught" then 6 new redaction tests passing. One test assumption relaxed: I had asserted the refused-connection rejection is an `Error`; the driver gives an ErrorEvent-like object, so the test now only checks it is not null and carries no password (the security assertion is unchanged).

## Phase 5 (first real run, unique scenarios, stopped early)

### Descriptive words used as a dish name (#1, #2)
- **Symptom:** the agent found nothing and asked the user to relax filters.
- **Cause:** it called `search_restaurants` with `dish_query` "spicy" and "light"; `dish_query` matches dish names only.
- **Fix:** the `dish_query` description now says food names only and points to `min_spice` and `max_price`.
- **Before / after:** 2 of 2 saved runs failed this way / not yet re-run.

### English request answered in Hinglish (#1, #2)
- **Symptom:** English messages got Hinglish replies.
- **Cause (suspected):** the prompt's language line mentioned only Hinglish.
- **Fix:** the line now says English gets English, Hinglish only for a Hinglish message.
- **Before / after:** 2 of 2 saved runs / not yet re-run.
