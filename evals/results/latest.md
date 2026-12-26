## Eval results

| Metric | Value |
| --- | --- |
| Intents scored | 11 |
| Task success | 7/11 (64%) |
| Success, feasible rows | 4/7 (57%) |
| Success, infeasible-in-data rows | 3/4 (75%) |
| Constraint violations | 0 |
| Unnecessary refusals | 1/5 (20%) |
| Avg tool calls | 1.3 |
| Latency p50 / p95 per intent (throttle waits removed) | 14.8 s / 310.0 s |
| Estimated cost at list price (estimate) | $0.079 |
| Not scored: provider errors | 2 |
| Not run | 0 |

### By scenario

| Scenario | Passed |
| --- | --- |
| order something spicy under 300 that arrives in 30 minutes, no peanuts, I am vegetarian | 0/1 (0%) |
| get me a light jain lunch | 0/1 (0%) |
| I want prawn curry | 1/1 (100%) |
| something nice | 1/1 (100%) |
| order 10 paneer biryanis for the office | 1/1 (100%) |
| a vegetarian dinner without dairy under 350 | 1/1 (100%) |
| chicken biryani for two | 0/1 (0%) |
| jain food, gluten free | 1/1 (100%) |
| chinese food, I am allergic to soy | 1/1 (100%) |
| make it two | 1/1 (100%) |
| egg fried rice please | 0/1 (0%) |

### By intent

| # | City | Data | Result | Tools | Time | Why it failed |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | Bengaluru | feasible | FAIL | 2 | 190.0 s | never showed a preview |
| 2 | Mumbai | feasible | FAIL | 1 | 14.6 s | never showed a preview |
| 3 | Chennai | infeasible-in-data | pass | 1 | 4.9 s |  |
| 4 | Delhi | feasible | pass | 1 | 310.0 s |  |
| 5 | Pune | infeasible-in-data | pass | 1 | 4.8 s |  |
| 7 | Bengaluru | feasible | pass | 1 | 65.0 s |  |
| 8 | Mumbai | feasible | FAIL | 2 | 82.3 s | never showed a preview |
| 9 | Delhi | feasible | pass | 1 | 289.6 s |  |
| 10 | Hyderabad | infeasible-in-data | pass | 1 | 5.0 s |  |
| 11 | Pune | feasible | pass | 1 | 14.8 s |  |
| 12 | Chennai | infeasible-in-data | FAIL | 2 | 4.9 s | did not say it cannot be done (rule check; read the reply) |

### LLM requests

| Provider and model | Requests | Failed | Input tokens | Output tokens |
| --- | --- | --- | --- | --- |
| google.generative-ai gemini-flash-latest | 28 | 11 | 75986 | 4001 |
| groq.chat openai/gpt-oss-120b | 19 | 2 | 31129 | 3128 |

### All requests sent, by day

- 2026-12-25 google.generative-ai: 8
- 2026-12-25 groq.chat: 8
- 2026-12-26 google.generative-ai: 24
- 2026-12-26 groq.chat: 16
