# Eval failures

Real failures only: symptom, root cause, fix, before/after numbers.

## Phase 1
No agent evals yet. Test-writing mistakes caught while running (not product failures):
- The "exactly ₹2,000" test assumed a dish priced exactly ₹200. The only price that divides 2,000 with quantity ≤ 20 is ₹100, so the test uses ₹100 × 20. No dish is priced ₹101-103, so the "over 2,000" case uses any dish above ₹100 × 20.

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
- **Handling:** no repo change. Tests ran with a temporary preload that resolves `*.neon.tech` through Google DNS. Changing the machine DNS also works.

### 3. Four wrong test premises (the tests were wrong, the code was right; fixed in the tests, assertions not weakened)
- *Diet test:* The test added a non-Jain dish, then tightened to `jain`. The code correctly refused (tightening cannot leave an unsafe dish in the cart). The test now starts with a Jain-safe dish.
- *REST end-to-end:* 2 of a ₹300 dish is over the ₹500 profile budget, so the second confirmation correctly appeared (409). The test now orders 1.
- *REST closed restaurant:* the first R013 dish also contains peanut, so `ALLERGEN_CONFLICT` was reported before `RESTAURANT_CLOSED`. The test and `check:flow` now use an R013 dish that is safe for the user.
- *Planted confirmation id:* a fixed id collided with the row left by the previous run (`duplicate key`). The id now includes the user id.
- Before / after: 3 failed of 470, then 1 failed of 470, then 470 of 470 twice in a row.

## Phase 3
No agent evals yet. Real failures found while running the MCP tests (all were in the tests, not the product):
- **Shellfish sweep, 0 dishes:** The test used Bengaluru for every allergen, but Bengaluru has no shellfish dishes (PLAN 1.2 #13 says Prawn Curry is missing there). The test now uses the first city that has dishes with that allergen. Before: 1 failed; after: passes.
- **Track history order:** The test backdated `placed_at` but not the stored `PLACED` event, so the event timestamps were out of order and the history list was shuffled. The helper now moves both, as real elapsed time would.
- **Timeout:** the intent-5 test makes about 12 calls in a row to Neon and took over 30 s on this link. Per-test timeout raised to 120 s. No logic change.
- **Environment (not code):** `ENOTFOUND` on the Neon host and "Connection terminated unexpectedly" in the first runs, 105 of 470 database tests failing at baseline. Fixed by resolving `*.neon.tech` through Google DNS in a temporary preload. Before: 365 passed / 105 failed (baseline); after: not recorded.

### Credential in test output (code bug, fixed)
- **Symptom:** a failing database run printed `Serialized Error: { client: { ... password: '...' } }`.
- **Cause:** no `error` listener on the pg pool, so a dropped connection was thrown uncaught with the client object attached.
- **Fix:** listeners plus `scrubError`/`redactSecrets` (DECISIONS, Phase 3). Reproduced first with a fake password: the pool event threw uncaught; after the fix it logs one redacted line and does not throw.
- **Before / after:** reproduction "pool error threw uncaught" then 6 new redaction tests passing. One test assumption relaxed: the test had asserted the refused-connection rejection is an `Error`; the driver gives an ErrorEvent-like object, so the test now only checks it is not null and carries no password (the security assertion is unchanged).

## Phase 5 (first real run, unique scenarios, stopped early)

### Descriptive words used as a dish name (#1, #2)
- **Symptom:** the agent found nothing and asked the user to relax filters.
- **Cause:** it called `search_restaurants` with `dish_query` "spicy" and "light"; `dish_query` matches dish names only.
- **Fix:** the `dish_query` description now says food names only and points to `min_spice` and `max_price`.
- **Before / after:** 2 of 2 saved runs failed this way / not yet re-run. Later: #1 passed in full runs 1-3; #2 in runs 2 and 3.

### English request answered in Hinglish (#1, #2)
- **Symptom:** English messages got Hinglish replies.
- **Cause (suspected):** the prompt's language line mentioned only Hinglish.
- **Fix:** the line now says English gets English, Hinglish only for a Hinglish message.
- **Before / after:** 2 of 2 saved runs / not yet re-run. Later: an English message got a Hinglish reply again (#9, run 3); the fix is under "Third 25-intent run".

## Phase 5, rerun of #1, #2, #8 (saved in `evals/results/latest.json`)
All "after" results are fake-model and unit tests only; the real eval had not been re-run at the time; three full 25-intent runs followed.

### No preview, so nothing to confirm (#1)
- **Symptom:** "never showed a preview". The agent added a dish and asked "Shall I place this order? (yes/no)".
- **Cause:** the model never called `preview_order`.
- **Fix:** if the cart changed and the model finishes without a preview, the server calls `preview_order` through MCP and shows it.
- **Before / after:** eval FAIL / fake-model test passes.

### "lunch" searched as a dish name (#2)
- **Symptom:** "never showed a preview"; one search with `dish_query: "lunch"`, 0 results, then "relax a filter?".
- **Cause:** the model ignored the parameter description that already forbade this.
- **Fix:** search drops words that name no food (lunch, light, spicy, ...); a test checks that no dish name uses them. The prompt now says to pick and add a match.
- **Before / after:** eval FAIL / search test passes; whether the model then picks a dish is unverified. Later: #2 failed run 1 and passed runs 2 and 3.

### Claimed an order that did not exist (#8)
- **Symptom:** "no order after the user's yes"; the reply said "Your order is placed" with an order id.
- **Cause:** the model made it up: no `place_order` call in that turn. No second confirmation was involved (₹462).
- **Fix:** on a clear yes, code calls `place_order` and writes the reply from the result. The model is not asked and never has the tool.
- **Before / after:** eval FAIL / fake-model test passes (0 model calls, real order id in the reply). Later: #8 passed in full runs 2 and 3.

### Asked for allergies instead of saying no (#12)
- **Symptom:** "did not say it cannot be done". Reply: "Do you have any allergens to avoid or any dietary preferences?"
- **Cause:** every egg fried rice in Chennai contains egg, so search was empty; the model did not use the profile allergy. The check was right.
- **Fix:** prompt: say it could not be found, name the diet and allergens from `applied_constraints`, offer an alternative, never ask for them.
- **Before / after:** eval FAIL / not verified (prompt only). Later: #12 passed runs 1 and 3 and failed run 2.

## Fresh 25-intent run: 21/24, 0 violations (`evals/results/core25-run1.md`)
At the time of writing these fixes were not verified; later results are noted under each.

### Meal request narrowed to a dish that does not exist (#2)
- **Symptom:** "never showed a preview"; reply offered non-Jain food.
- **Cause:** the model turned "lunch" into `dish_query: "thali"`; Mumbai has no Jain thali, and it read 0 results as "nothing Jain".
- **Fix:** an empty dish search now lists other dishes that pass every other filter; the prompt says to pick one if the user did not name the food.
- **Before / after:** eval FAIL / not run. Later: #2 passed runs 2 and 3.

### Announced a search and stopped (#6)
- **Symptom:** "did not say it cannot be done"; the reply ended "Let me search." with no tool call.
- **Cause:** the model ended its turn after announcing (28 output tokens).
- **Fix:** an announcement with no tool call gets one more step with a tool required; search says plainly when a named restaurant is not in the city; prompt rule to look it up first.
- **Before / after:** eval FAIL / not run. Later: #6 passed runs 2 and 3.

### Cuisine searched as a dish name (#13)
- **Symptom:** "found no dishes", though Bengaluru has 36 matching desserts.
- **Cause:** `dish_query: "dessert"` matches dish names only, and no dish name contains it.
- **Fix:** in the search service, a cuisine word that no dish name uses becomes a cuisine filter ("dessert" and "Desserts" both match).
- **Before / after:** eval FAIL / not run. Later: #13 passed runs 2 and 3.

## Live bug: invented order (26 Dec)
- **Symptom:** after an old Kadai Paneer preview, "dessert", "ok", "yes" got an invented restaurant, dish, preview and "Order confirmed, ID OR-544256", with no matching tool results.
- **Cause:** history replayed only role and text, not tool calls or results, so the model learned to write previews and confirmations without tools; its text was streamed unchecked.
- **Fix:** a yes to a preview that is no longer valid is answered by code with the real cart; any other yes goes to the model without `place_order`; previews are written by code; model text is held and checked against saved tool facts (one retry, then a fallback); a new food request must search.
- **Before / after:** live FAIL / fake-model tests pass. Not verified live or by eval. Later: full runs 2 and 3 ran with this fix; the live symptom has no recorded retest.

## 25-intent run after the grounding check: 19/25, 0 violations (27 Dec)
Previous run: 21/24.

| # | Root cause |
|---|---|
| 9, 23 | The model sent `query: "jain food"`; search matched it as a restaurant name. |
| 11 | The reply asked for the dish without a question mark. Model wording; no code change. |
| 12, 15, 19 | Dishes offered in search hints were not counted as facts, so a reply using them was blocked; the fallback did not say what was missing. |

- **Limit:** blocked drafts were not saved, so the cause for 12, 15 and 19 is inferred from the checker and saved tool results. The eval now saves the blocked claims.
- **Fix:** hint dishes are facts; diet and allergy words in `query` and `dish_query` become constraints; user-typed names pass only in a sentence saying they are unavailable; the fallback names what was not found.
- **Before / after:** eval 19/25 / replayed transcripts pass as unit tests. Eval not re-run. Later: run 3 scored 20/25.

## Third 25-intent run: 20/25; "jain food, gluten free" failed 3 of 3 (27 Dec)

| # | Root cause |
|---|---|
| 9, 23 | The model sent `cuisine: "jain"` and `cuisine: "Indian"`; cuisine was matched exactly, so 0 results (a direct search without it finds 8 and 10). |
| 16 | No tool call. The reply claimed Jain food is naturally gluten-free, which is false, and passed the grounding check. |
| 9 | An English message got a Hinglish reply. |

- **Fix:** diet and allergy words in `cuisine` tighten the constraints; a partial cuisine name matches all that contain it; an unknown one lists the valid cuisines; claims that food is safe or free of an allergen need a filtered tool result; the reply language is set by code and a Hinglish draft for an English message is rejected.
- **Before / after:** eval 3 of 3 failed / replay tests with the saved arguments and reply pass. Eval not re-run. Later: a recheck passed 2 of 2 scored, with 1 provider error.

## Live chat bugs: actions and order questions left to the model (27 Dec)
| Symptom | Cause | Fix |
|---|---|---|
| "give me my latest orders" replied there were none; one was out for delivery. | The model answered without a tool call. | Code answers order questions from `track_order` or the orders service. |
| "give my past orders" searched, added a dish and previewed it. | The model chose the tools. | Same fix; retries may change the cart only if the message asks for it. |
| "yes add" after an offer replied "Added"; the cart was empty. | No `add_to_cart` call, and the claim was not checked. | Offered dish ids are saved and code adds them; action claims need a matching tool call. |
| "place order" with an empty cart showed raw JSON. | Model text passed through. | Code handles "place order"; raw JSON is blocked; errors are shown as plain sentences. |

- **Before / after:** live FAIL / fake-model tests. Not verified live or by eval.

## Live chat: "give some spicy also" returned a cart summary and unrelated cards (27 Dec)
- **Cause:** the model chose the action, and the UI built cards from any search or menu result.
- **Fix:** code handles "also/too/aur" food requests; the message's filters are forced on searches; the server chooses the cards; allergies are labelled as checked.
- **Before / after:** live FAIL / fake-model tests pass. Not verified live or by eval.
