# AI usage log

## Phase 0
- **AI wrote:** project scaffold, `/mcp` handler with Origin and bearer checks, ping tool, health route, tests, probe scripts, this doc set.
- **Verified by running:** 10 vitest tests pass; `next build` passes; production server answered curl (401, 403, 200) and both the MCP SDK client and the AI SDK MCP client listed `ping` and called it.
- **Found and fixed during the run:** vitest `test.include` broke the runner. A leftover server on port 3100 gave a false 401; I stopped it by process id.
- **Still to verify by the human:** keys, accounts, deploy, Inspector, quota measurements.
