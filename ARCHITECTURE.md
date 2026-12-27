# Architecture

One Next.js app serves the web UI, the REST API, the MCP endpoint and the agent. Postgres (Neon) holds all state.

## Diagram

```mermaid
flowchart LR
  UI[Web UI] --> REST["/api/*"]
  UI -->|SSE stream| CHAT["/api/chat"]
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

| Path | Role |
| --- | --- |
| `src/core` | Pure rules: allergens, diet, budgets, hours, ETA, cart hash, sanitiser. `checkCart` in `guardrails.ts` holds every cart rule. |
| `src/services` | Auth, search, cart, orders, simulator, rate limits. The only layer that touches the database. |
| `src/mcp` | Origin and bearer checks, 8 thin tools. Stateless Streamable HTTP with JSON replies. |
| `src/app/api` | REST routes, chat stream. |
| `src/agent` | Model chain, confirmation gate, intent matching, claim checks, templated replies. |

A test (`tests/boundary.test.ts`) stops `src/mcp`, `src/app/api` and `src/agent` from importing the database or guardrails directly.

## Data model

Restaurants and dishes come from files in `data/`; ids are unchanged. User data is in Postgres ([src/db/schema.ts](src/db/schema.ts)).

```mermaid
erDiagram
  users ||--o{ tokens : has
  users ||--o| carts : has
  users ||--o{ cart_items : has
  users ||--o{ confirmations : has
  users ||--o{ orders : places
  confirmations ||--o| orders : creates
  orders ||--o{ order_events : records
  users ||--o{ conversations : has
  conversations ||--o{ messages : holds
  conversations ||--o| conversation_state : has
```

| Table | Holds |
| --- | --- |
| `users` | Profile: diet, allergens, city, address, budget |
| `tokens` | SHA-256 of bearer tokens, with expiry |
| `carts`, `cart_items` | One cart per user, its restaurant and the limits stated in chat |
| `confirmations` | Preview ids with cart hash, total, status, expiry |
| `orders`, `order_events` | Orders and status history |
| `conversations`, `messages` | Chat history; each reply also saves seen dishes, facts from tool results and the pending offer |
| `conversation_state` | The preview waiting for a yes |
| `rate_limits` | Fixed-window counters |

## Order flow

```mermaid
sequenceDiagram
  participant U as User
  participant G as Genie (code)
  participant M as /mcp
  U->>G: food request
  G->>M: search, add_to_cart (model or code)
  G->>M: preview_order
  M-->>G: confirmation_id, items, total, ETA
  G-->>U: preview, reply "yes"
  U->>G: yes
  G->>M: place_order (code, saved id)
  opt second confirmation needed
    M-->>G: SECOND_CONFIRMATION_REQUIRED
    G-->>U: exact total, reply "yes"
    U->>G: yes
    G->>M: place_order with confirm_total
  end
  M-->>G: order
  G-->>U: order id, total, ETA
```

1. `add_to_cart` runs `checkCart` on catalog data. Prices come from the catalog, never from the caller.
2. `preview_order` re-checks and issues a confirmation id bound to the user and cart hash, single use, 10 minutes.
3. `place_order` locks the rows, re-checks, and consumes the id. A repeat call returns the same order.
4. Orders over ₹2,000, over the profile budget, or after a raised budget need a second call with `confirm_total`.
5. Status is derived from `placed_at` when read: PLACED, ACCEPTED, PREPARING, OUT_FOR_DELIVERY, DELIVERED. Cancel works in the first two.

- **Allergens and diet:** tighten-only. Missing allergen data blocks the dish for a user with allergies; dish names also count.
- **Budget:** a budget stated in the request is hard; the profile budget warns (hard with `STRICT_PROFILE_BUDGET=true`).

## Genie

Genie calls its own `/mcp` with the user's token. Models are tried in order with per-model cooldowns, held in memory per server instance.

### Confirmations run in code

The model is never given `place_order`. Code calls it only when a preview was shown in an earlier reply and the whole message is a strict English or Hinglish yes. The id and `confirm_total` come from `conversation_state`, not from the model. A cart change clears the pending id. If the model changes the cart and does not preview, code previews it. The preview and result text are written by code.

### Pending offers

When a reply offers dishes, their ids and the limits used to find them are saved with that reply. "Yes" or the dish name in the next message makes code add and preview it, without the model. Several matches lead to "Which one should I add?". An offer is open only while it was made by the last reply.

### Requests that skip the model

| Message | What code does |
| --- | --- |
| Latest order or order status | `track_order` |
| Past orders | Reads the orders service |
| "Place order", "checkout" | Views and previews the cart |
| Yes to a preview, or to an offer | Places the order, or adds the dish |
| Small cart changes ("remove the naan", "aur ek naan") | Changes the cart, then previews |
| "Also" / "too" / "aur" food requests with a cart | Lists more options |

Other messages go to the model. Filters stated in the message (spicy, price limit, veg) are applied to its searches.

### Claim checks

Model text is held back until checked:

- Prices, ETAs, ids, dish and restaurant names must come from a tool result in the conversation.
- "Added", "placed", "cancelled" and statements about which orders exist need a matching tool call in that turn.
- "Free of an allergen" claims need a filtered tool result.
- Raw JSON and a Hinglish reply to an English message are rejected.

A failing draft gets one retry that must call a tool. Retries can read, and can change the cart only if the message asked for it. If the retry also fails, code sends a fixed reply.

## Why one restaurant per order

An order has one `restaurant_id`, one ETA (that restaurant's distance and its dishes' prep times), one open or closed check and one status. Several restaurants would need several deliveries, ETAs and cancellations behind a single confirmation. `checkCart` returns `DIFFERENT_RESTAURANT`; `replace_cart` starts again elsewhere.

## Security

- **Auth:** passwords use salted scrypt. Bearer tokens are random and stored only as SHA-256 hashes.
- **Isolation:** the user comes from the token, never from tool input.
- **Origin:** `/mcp` allows requests with no `Origin`; other origins must be this app, localhost or listed.
- **Untrusted text:** sentences in restaurant descriptions that look like instructions are removed and flagged.
- **Abuse limits:** login, signup, token creation and chat are rate limited in Postgres.
- **Errors and logs:** unexpected tool errors return a fixed message; database errors are redacted before logging.

## Trade-offs

| Choice | Cost |
| --- | --- |
| Stateless MCP, JSON replies | No server push; `GET` and `DELETE` return 405 |
| Server-side two-step confirmation | The server cannot know whether an external MCP client really asked its user |
| Code handles confirmations and simple requests | Phrases outside the patterns go to the model |
| Claim checks by pattern | A wrong claim worded differently can pass; a true one can be blocked |
| Reply text sent after checks | No word-by-word streaming |
| Order status derived from `placed_at` | Demo clock, no real delivery events |
| Cart panel polls for status | Updates every 10 seconds, no push |
| One restaurant per order | Two places need two orders |
| Pattern-based sanitiser | Can miss injections worded differently |
| Name keywords for allergens | Hidden ingredients are not detected |
| Free LLM tiers with a fallback chain | Variable speed and behaviour across models |
| Compacted tool results for the model | The model does not see restaurant descriptions |

More detail: [docs/DECISIONS.md](docs/DECISIONS.md).
