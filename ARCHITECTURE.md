# Architecture

One Next.js app serves the web UI, the REST API, the MCP endpoint and the agent. Postgres (Neon) holds all state.

```mermaid
flowchart LR
  UI[Web UI] --> REST["/api/*"]
  UI --> CHAT["/api/chat"]
  CHAT --> AGENT[Genie agent]
  AGENT --> LLM[Groq / Gemini]
  AGENT -->|user's bearer token| MCP["/mcp"]
  EXT[External MCP client] --> MCP
  REST --> SVC[src/services]
  CHAT --> SVC
  AGENT --> SVC
  MCP --> SVC
  SVC --> CORE[src/core: guardrails]
  SVC --> DB[(Postgres)]
  CORE --> CAT[data/ catalog, read-only]
```

## Layers

| Path | Role |
| --- | --- |
| `src/core` | Pure rules: allergens, diet, budgets, hours, ETA, cart hash, sanitiser. `checkCart` in `guardrails.ts` holds every cart rule. |
| `src/services` | Auth, search, cart, orders, simulator, rate limits. The only layer that touches the database. |
| `src/mcp` | Origin and bearer checks, 8 thin tools. |
| `src/app/api` | REST routes, chat stream. |
| `src/agent` | Model chain, confirmation gate, prompts, templated replies. |

A test (`tests/boundary.test.ts`) stops `src/mcp`, `src/app/api` and `src/agent` from importing the database or guardrails directly.

## Data model

Catalog (restaurants, dishes) comes from files in `data/`; ids are unchanged. Postgres tables ([src/db/schema.ts](src/db/schema.ts)):

| Table | Holds |
| --- | --- |
| `users` | Profile: diet, allergens, city, address, budget |
| `tokens` | SHA-256 of bearer tokens, with expiry |
| `carts`, `cart_items` | Cart and the constraints stated in chat |
| `confirmations` | Preview ids with cart hash, status, expiry |
| `orders`, `order_events` | Orders and status history |
| `conversations`, `messages`, `conversation_state` | Chat history and gate state |
| `rate_limits` | Fixed-window counters |

## Ordering and guardrails

1. `add_to_cart` runs `checkCart` on catalog data. Only dish id and quantity are taken from the caller.
2. `preview_order` re-checks and issues a confirmation id bound to the user and cart hash, single use, 10 minutes.
3. `place_order` locks the rows, re-checks, and consumes the id. A repeat call returns the same order.
4. Orders over ₹2,000, over the profile budget, or after a raised budget need a second call with `confirm_total`.

- **Allergens and diet:** tighten-only. Missing allergen data blocks the dish for a user with allergies; dish names also count.
- **Budget:** a budget stated in the request is hard; the profile budget warns (hard with `STRICT_PROFILE_BUDGET=true`).
- **Untrusted text:** sentences in restaurant descriptions that look like instructions are removed and flagged; tool results say the text is data.

The server cannot know whether an external MCP client really asked its user before calling `place_order`. It enforces the two-step id and the second confirmation only.

## Genie

Genie calls its own `/mcp` with the user's token. The model never gets `place_order`: code calls it when the reply to a shown preview is a strict English or Hinglish yes. If the model changes the cart and does not preview, code previews. Models are tried in order with per-model cooldowns, held in memory per server instance.

## Security

- **Auth:** passwords use salted scrypt. Bearer tokens are random and stored only as SHA-256 hashes.
- **Isolation:** the user comes from the token, never from tool input.
- **Origin:** `/mcp` allows requests with no `Origin`; other origins must be this app, localhost or listed.
- **Untrusted data and orders:** see "Ordering and guardrails" above.
- **Abuse limits:** login, signup, token creation and chat are rate limited in Postgres.
- **Errors and logs:** unexpected tool errors return a fixed message; database errors are redacted before logging.

## Trade-offs

| Choice | Cost |
| --- | --- |
| Stateless MCP, JSON replies | No server push; `GET` and `DELETE` return 405 |
| Order status derived from `placed_at` | Demo clock, no real delivery events |
| Pattern-based sanitiser | Can miss injections worded differently |
| Name keywords for allergens | Hidden ingredients are not detected |
| Free LLM tiers with a fallback chain | Variable speed and behaviour across models |
| Compacted tool results for the model | The model does not see restaurant descriptions |

More detail: [docs/DECISIONS.md](docs/DECISIONS.md).
