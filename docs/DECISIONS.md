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
