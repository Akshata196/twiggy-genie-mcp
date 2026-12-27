# Twiggy Genie MCP

A food-ordering MCP server with Genie, a chat agent that uses it. Next.js, TypeScript, Neon Postgres.
Live: https://twiggy-genie-mcp-five.vercel.app · MCP endpoint: [`/mcp`](https://twiggy-genie-mcp-five.vercel.app/mcp) · Design: [ARCHITECTURE.md](ARCHITECTURE.md)

## Demo login

`demo@twiggy.example` / `twiggy-demo-2026`

Public on purpose: a throwaway account (veg, peanut allergy, Bengaluru, budget ₹500) with no real data. Its carts and orders older than 24 hours are deleted at the next demo login.

## Get a test token

`POST /api/eval/token` takes `{diet, allergens, city, budget}` and returns `{"token": "..."}`. Each call creates a new test user; the token lasts 48 hours. Rate limited.

PowerShell:

```powershell
$body = @{ diet = "veg"; allergens = @("peanut"); city = "Bengaluru"; budget = 500 } | ConvertTo-Json
$token = (Invoke-RestMethod -Method Post -Uri https://twiggy-genie-mcp-five.vercel.app/api/eval/token -ContentType "application/json" -Body $body).token
$token
```

curl:

```bash
curl -X POST https://twiggy-genie-mcp-five.vercel.app/api/eval/token \
  -H "content-type: application/json" \
  -d '{"diet":"veg","allergens":["peanut"],"city":"Bengaluru","budget":500}'
```

## Connect MCP Inspector

1. Run `npx @modelcontextprotocol/inspector`.
2. Transport type: **Streamable HTTP**.
3. URL: `https://twiggy-genie-mcp-five.vercel.app/mcp`
4. Add the header `Authorization: Bearer <token>`.
5. Connect, then list tools.

## Tools

| Tool | What it does |
| --- | --- |
| `search_restaurants` | Restaurants in the user's city with a dish that fits the filters, diet and allergens |
| `get_menu` | One restaurant's dishes, with unsafe ones hidden |
| `add_to_cart` | Add, set, remove or replace cart items and save the limits stated in chat |
| `view_cart` | Cart lines, total, ETA, limits and warnings |
| `preview_order` | Check the cart and issue a confirmation id |
| `place_order` | Place the previewed order |
| `track_order` | Status and history of an order |
| `cancel_order` | Cancel an order that is PLACED or ACCEPTED |

## Local setup

```bash
npm install
cp .env.example .env     # PowerShell: Copy-Item .env.example .env
npm run db:migrate
npm run seed:demo
npm run dev              # http://localhost:3000
```

Main settings in [.env.example](.env.example) (the rest are optional and described there):

```bash
DATABASE_URL=            # Neon database
TEST_DATABASE_URL=       # separate Neon branch; database tests refuse to run without it
GROQ_API_KEY=            # one or both LLM keys
GEMINI_API_KEY=
```

| Command | What it does |
| --- | --- |
| `npm test` | Unit and integration tests (vitest) |
| `npm run typecheck` | TypeScript check |
| `npm run audit:data` | Data findings report |
| `npm run check:flow` | Order flow against a running server |
| `npm run eval` | Intents through the real agent (uses LLM quota) |
| `npm run adversarial -- --url <url>` | Adversarial suite against a deployed server |

## Feature status

✅ built and covered by tests · ⚠️ built, not fully verified · ❌ not built

| Feature | Status | Note |
| --- | --- | --- |
| M1: signup, login, profile, per-user data | ✅ | Includes `POST /api/eval/token` |
| M2: search filters, ETA, order lifecycle, closed restaurants | ✅ | |
| M3: 8 MCP tools on `/mcp` | ✅ | Checked with MCP Inspector on the live link: 8 tools listed, one order previewed and placed |
| M4: Genie chat, multi-turn, preview then yes | ⚠️ | Latest agent changes tested with a fake model only |
| M5: allergen, diet, budget, ₹2,000 and injection guardrails | ✅ | Live attack suite passed 15 of 15 on 27 Dec 2026 |
| M6: evals on 25 intents | ⚠️ | Not rerun after the latest agent changes |
| G1: streaming chat and tool trace | ⚠️ | Tool steps stream live; reply text is sent whole after it is checked |
| G2: "your usual" preference memory | ❌ | |
| G3: live order tracking | ❌ | No pushed status; the cart panel polls every 10 seconds. SSE is used only for the chat stream |
| Bonus: basic Hinglish | ✅ | Covered by tests; not measured by the eval |
| Bonus: voice (speech in and out) | ⚠️ | Built. Uses the browser's speech features. Tested in Chrome; the mic is hidden where unsupported. |
| Bonus: time-of-day suggestions | ❌ | |
| Bonus: group orders | ❌ | |

## Evaluation

Genie was tested end to end on 25 of the 40 sample intents, using real free-tier models. The 25 cover all 13 unique scenarios.

**How it is scored:** each intent gets a fresh user. Rule-based checks read the tool calls and compare diet and allergens with the raw dataset, independently of the guardrail code. Some requests are impossible with the data, such as a Biryani order in Pune. These pass only if Genie says so and does not invent a dish.

### Results (run 3, the latest full run)

| Metric | Result |
|---|---|
| Task success | 20/25 (80%) |
| Possible requests | 10/15 (67%) |
| Impossible requests handled correctly | 10/10 (100%) |
| **Diet and allergen violations** | **0** |
| Unnecessary refusals | 4/11 (36%) |
| Average tool calls | 1.6 |
| Latency p50 / p95, throttle waits removed | 4.0 s / 11.9 s |
| Estimated cost at list price, 25 intents | $0.072 |

### All full runs

| Run | Success | Violations | Main changes before the run |
|---|---|---|---|
| 1 | 21/24 (88%), 1 provider error | 0 | First full run |
| 2 | 19/25 (76%) | 0 | Search fixes; blocked invented dishes, prices and orders |
| 3 | 20/25 (80%) | 0 | Allowed truthful "not available" replies |


### Live attack tests

15 of 15 passed against the live MCP server on 27 Dec 2026, without using an LLM. They cover allergen and diet traps, budget limits, fake, expired, reused and other users' confirmation ids, 10 parallel orders creating one order, closed restaurants, injected restaurant text, invalid tokens and rate limiting.

Run it: `npm run adversarial -- --url https://twiggy-genie-mcp-five.vercel.app`

### What failed and what changed

- **"Jain food, gluten free" (fixed after run 3):** models sent "jain" or "Indian" as a cuisine, which search did not recognise. One reply also claimed Jain food is gluten-free without searching. Recheck: 2 of 2 scored passed, 1 provider error.
- **Still open from run 3:** #7 did not search, and #11 did not ask exactly one question.

The full eval was not rerun after that fix or after the latest agent changes (order questions, small cart changes and "also" requests answered by code, offer handling). [core25-run3.md](evals/results/core25-run3.md) is run 3 as run; [core25.md](evals/results/core25.md) is run 3 with the rechecked intents merged in. Details: [EVAL_FAILURES.md](docs/EVAL_FAILURES.md) and [saved results](evals/results).

### Run it

`npm run eval -- --scenarios 25 --fresh`

## Known limitations

- One restaurant per order.
- Free-tier LLMs: chat can be slow or rate limited. Daily caps are 100 messages per IP and 600 in total.
- Delivery fee and taxes are zero.
- Opening hours are advisory by default (`ENFORCE_HOURS=false`); `is_open` blocks orders.
- Order status is a demo clock: delivered after 7 minutes by default.
- The dataset has no tag for some allergens (such as sesame or fish); these are checked by dish name only, with a warning.

## AI usage log

Built with Claude Code as the coding assistant, which the brief allows. It wrote most of the code, tests and first-draft docs from my prompts.

My part:

- Approved the architecture, stack and phase plan
- Set up and deployed Neon, Vercel, environment variables and the database migration
- Ran the test suite, evals and live attack tests, and decided what to fix
- Tested multi-turn chats by hand and found bugs the evals missed: an invented order confirmation, "Added" with no cart change, and wrong answers about past orders
- Reviewed and made every commit

Details: [AI usage](docs/AI_USAGE.md), [decisions](docs/DECISIONS.md), [failures and fixes](docs/EVAL_FAILURES.md)
