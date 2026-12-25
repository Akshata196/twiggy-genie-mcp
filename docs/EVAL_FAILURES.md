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
