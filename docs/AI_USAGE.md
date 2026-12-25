# AI usage log

## Phase 0
- **AI wrote:** project scaffold, `/mcp` handler with Origin and bearer checks, ping tool, health route, tests, probe scripts, this doc set.
- **Verified by running:** 10 vitest tests pass; `next build` passes; production server answered curl (401, 403, 200) and both the MCP SDK client and the AI SDK MCP client listed `ping` and called it.
- **Found and fixed during the run:** vitest `test.include` broke the runner. A leftover server on port 3100 gave a false 401; I stopped it by process id.
- **Still to verify by the human:** keys, accounts, deploy, Inspector, quota measurements.

## Phase 1
- **AI wrote:** all of `src/core/*`, `tests/core/*` (tests first, run red, then code), `scripts/audit-data.ts`, these doc entries.
- **Verified by running:** `npm test` 301 passed (10 files); `npm run typecheck` clean; `npm run audit:data` reproduces 8 flagged, 9 closed, 12 overnight, 46 base dishes, 2304 size-suffix rows, 692 groups, 430 spice-0 rows.
- **Corrected during the run:** two wrong test assumptions about dish prices (see EVAL_FAILURES). A TypeScript null error in a test.
- **Still to verify by the human:** the allergen name-keyword table and the audit list review; the 5 walkthrough questions.
