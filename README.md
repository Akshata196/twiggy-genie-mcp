# Twiggy Genie MCP

A food-ordering MCP server with "Genie", a chat agent that uses it. Solo hackathon build; first commit 2026-12-24.

Next.js + TypeScript, Neon Postgres, MCP TypeScript SDK v1.x (stateless Streamable HTTP), Vercel AI SDK with Groq and Gemini models. Design: [ARCHITECTURE.md](ARCHITECTURE.md).

## Live

- App: https://twiggy-genie-mcp-five.vercel.app
- MCP endpoint: https://twiggy-genie-mcp-five.vercel.app/mcp

## Setup

```bash
npm install
cp .env.example .env     # fill DATABASE_URL and GROQ_API_KEY and/or GEMINI_API_KEY
npm run db:migrate
npm run seed:demo
npm run dev              # http://localhost:3000
```

`TEST_DATABASE_URL` must be a separate Neon branch; database tests refuse to run without it. All other settings are optional and described in [.env.example](.env.example).

## Demo login

`demo@twiggy.example` / `twiggy-demo-2026`

Public on purpose: a throwaway account (veg, peanut allergy, Bengaluru, budget ₹500) with no real data. Its carts and orders older than 24 hours are deleted at the next demo login.

## MCP access

Get a token for a fresh test user (valid 48 hours, rate limited):

```bash
curl -X POST https://twiggy-genie-mcp-five.vercel.app/api/eval/token \
  -H "content-type: application/json" \
  -d '{"diet":"veg","allergens":["peanut"],"city":"Bengaluru","budget":500}'
# {"token":"..."}
```

Connect to `/mcp` with `Authorization: Bearer <token>`.

Tools: `search_restaurants`, `get_menu`, `add_to_cart`, `view_cart`, `preview_order`, `place_order`, `track_order`, `cancel_order`.

## Commands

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
| Signup, login, profile, per-user tokens | ✅ | |
| `POST /api/eval/token` | ✅ | |
| 8 MCP tools on `/mcp` | ⚠️ | Tested in-process with the MCP client SDK; no recorded MCP Inspector or live-URL check |
| Allergen, diet, budget and confirmation guardrails | ✅ | |
| Order simulator, tracking, cancel | ✅ | |
| Genie streaming chat and cart panel | ⚠️ | Agent logic tested with a fake model; latest real-model results await the final eval run |
| Basic Hinglish | ⚠️ | Prompt and templated replies; not measured |
| Intent evals | ⚠️ | Final run pending |
| Adversarial suite | ⚠️ | Written; no recorded live run |
| Live deployment | ⚠️ | Health check returns 200 and `/mcp` without a token returns 401; the ordering flow on the live app has no recorded check |
| Pushed order status (SSE) | ❌ | The cart panel polls instead |
| "Your usual" preference memory | ❌ | |
| Voice input, time-of-day suggestions, group orders | ❌ | |

Test results are not quoted here: the last recorded full-suite count (470 passed) predates later phases.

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

### What failed and what changed

- **"Jain food, gluten free" (fixed after run 3):** models sent "jain" or "Indian" as a cuisine, which search did not recognise. One reply also claimed Jain food is gluten-free without searching. Recheck: 2 of 2 scored passed, 1 provider error.
- **Still open from run 3:** #7 did not search, and #11 did not ask exactly one question.

The full set was not rerun after the last fix. Details: [EVAL_FAILURES.md](docs/EVAL_FAILURES.md) and [saved results](evals/results).

### Run it

`npm run eval -- --scenarios 25 --fresh`

## Known limits

- Runs on free LLM tiers, so chat can be slow or rate limited (daily caps: 100 messages per IP, 600 total).
- Delivery fee and taxes are zero.
- Opening hours are advisory by default (`ENFORCE_HOURS=false`); `is_open` blocks orders.
- Order status is a demo clock: delivered after 7 minutes by default.
- The dataset has no tag for some allergens (such as sesame or fish); these are checked by dish name only, with a warning.

## AI usage

AI wrote most of the code, tests and docs. What was written, run and left unverified per phase is logged in [docs/AI_USAGE.md](docs/AI_USAGE.md). Choices and trade-offs: [docs/DECISIONS.md](docs/DECISIONS.md).
