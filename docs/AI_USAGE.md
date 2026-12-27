# AI usage log

## Phase 0
- **AI wrote:** project scaffold, `/mcp` handler with Origin and bearer checks, ping tool, health route, tests, probe scripts, this doc set.
- **Verified by running:** 10 vitest tests pass; `next build` passes; production server answered curl (401, 403, 200) and both the MCP SDK client and the AI SDK MCP client listed `ping` and called it.
- **Found and fixed during the run:** vitest `test.include` broke the runner. A leftover server on port 3100 gave a false 401; the AI stopped it by process id.

## Phase 1
- **AI wrote:** all of `src/core/*`, `tests/core/*` (tests first, run red, then code), `scripts/audit-data.ts`, the Phase 1 doc entries.
- **Verified by running:** `npm test` 301 passed (10 files); `npm run typecheck` clean; `npm run audit:data` reproduces 8 flagged, 9 closed, 12 overnight, 46 base dishes, 2304 size-suffix rows, 692 groups, 430 spice-0 rows.
- **Corrected during the run:** two wrong test assumptions about dish prices (see EVAL_FAILURES). A TypeScript null error in a test.

## Phase 2
- **AI wrote:** `src/db/*`, `src/services/*`, `src/core/location.ts` (plus one small refactor in `guardrails.ts`), the 14 REST routes and `_lib/http.ts`, `scripts/{migrate,seed-demo,flow-check}.ts`, all Phase 2 tests (written before the code), the Phase 2 doc entries.
- **Verified by running:** `npm test` 470 passed, 23 files, twice in a row, against the Neon test branch only (the guard was active; `DATABASE_URL` was never used). `npm run typecheck` clean, `npm run build` compiles. `npm run check:flow` against a local server started with `DATABASE_URL` forced to the test branch: 22 of 22 checks PASS (signup, login, search, menu, add, closed R013 refused, cart, fake id refused, preview, second confirmation, place, replay, track, cancel, eval token contract, /mcp 401 and 200).
- **Found and fixed by running:** Neon Pool failed in Node until `ws` was set as the WebSocket (code fix). Four AI-written tests had wrong premises and were corrected, not loosened (EVAL_FAILURES).
- **Not verified in this phase:** the production database and the live URL. Later: the live attack suite passed 15 of 15 (27 Dec).
- **AI mistake, reverted:** the AI ran `git rm --cached` on `src/app/api/dbprobe/route.ts`, which changed the git index against the project rule that the AI does not run git commands that change the repository. The index was restored with `git reset`; only the working-tree file was deleted.

## Phase 3
- **AI wrote:** `src/mcp/{tools,errors,server}.ts`, the 405 rule in `handler.ts`, the `INTERNAL_ERROR` code, `tests/db/mcpClient.ts`, `tests/db/mcpTools.test.ts` (58 tests, written before the code, run red where possible), `tests/mcpErrors.test.ts`, updates to `tests/mcp.test.ts`, the Phase 3 doc entries.
- **Verified by running:** tests against the Neon test branch only.
- **Found by running:** three wrong test premises (EVAL_FAILURES), and that the SDK client validates `structuredContent` even on errors, which decided the error shape.
- **Not verified in this phase:** MCP Inspector (proxy and direct), Claude Code, the live deploy. Later: MCP Inspector and the live attack suite were checked against the live deploy (27 Dec); Claude Code has no recorded check.
- **Secret exposure:** vitest printed a database password from a serialized error. The AI did not read `.env`; the value came from the test output.
- **Added after review:** `src/db/redact.ts`, pool and connection error listeners in `src/db/client.ts`, a vitest safety net, `tests/dbRedact.test.ts`. Verified by reproducing the uncaught pool error with a fake password before the fix.

## Phase 4 (backend)
- **AI wrote:** `src/agent/**`, the chat route and handler, `src/services/conversations.ts`, the `second_total` column, the Phase 4 tests (written before the code), the Phase 4 doc entries.
- **Verified by running:** gate, yes-list, failover, chat and boundary tests 77 passed with a fake model; schema tests 7 passed; typecheck clean; one tool call each from Gemini and Groq with the real MCP schemas.
- **Not verified in this phase:** a full chat turn with a real model, the production database, the live URL. Later: the eval ran full chat turns with real models.

## Phase 5
- **AI wrote:** `evals/**`, `tests/evals/oracle.test.ts`, the `wrap` hook in `src/agent/models.ts`.
- **Verified by running:** oracle, model-chain and boundary tests; typecheck. The eval itself has not been run by the AI. Later: results of three full 25-intent runs are saved in `evals/results`.

## Phase 6
- **AI wrote:** `evals/adversarial/**` and the `adversarial` npm script.
- **Verified by running:** typecheck and the offline dish pickers only. The AI has not run the live suite. Later: the live suite passed 15 of 15 (27 Dec).
- **AI wrote:** the per-model cooldown chain, `src/agent/fit.ts`, the 25-intent option and the Model column. Verified by unit tests and typecheck only; no real model call was made.
- **AI wrote:** code-side place and preview, `src/agent/templates.ts`, the non-food word filter and prompt changes. Verified by fake-model, search and boundary tests and typecheck; no real model call.
