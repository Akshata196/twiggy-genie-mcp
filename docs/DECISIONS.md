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
