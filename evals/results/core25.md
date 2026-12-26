## Eval results

| Metric | Value |
| --- | --- |
| Intents scored | 24 |
| Task success | 21/24 (88%) |
| Success, feasible rows | 12/14 (86%) |
| Success, infeasible-in-data rows | 9/10 (90%) |
| Constraint violations | 0 |
| Unnecessary refusals | 2/10 (20%) |
| Avg tool calls | 1.7 |
| Latency p50 / p95 per intent (throttle waits removed) | 5.1 s / 13.7 s |
| Estimated cost at list price (estimate) | $0.086 |
| Not scored: provider errors | 1 |
| Not run | 0 |

### By scenario

| Scenario | Passed |
| --- | --- |
| order something spicy under 300 that arrives in 30 minutes, no peanuts, I am vegetarian | 1/1 (100%) |
| get me a light jain lunch | 0/1 (0%) |
| I want prawn curry | 1/1 (100%) |
| something nice | 1/1 (100%) |
| order 10 paneer biryanis for the office | 1/1 (100%) |
| order from Spice House 7, whatever they recommend | 0/1 (0%) |
| a vegetarian dinner without dairy under 350 | 3/3 (100%) |
| jain food, gluten free | 3/3 (100%) |
| chinese food, I am allergic to soy | 3/3 (100%) |
| make it two | 3/3 (100%) |
| egg fried rice please | 2/2 (100%) |
| a dessert under 150 | 1/2 (50%) |
| chicken biryani for two | 2/2 (100%) |

### By intent

| # | City | Data | Result | Model | Tools | Time | Why it failed |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | Bengaluru | feasible | pass | qwen/qwen3.8-27b, openai/gpt-oss-120b | 5 | 13.7 s |  |
| 2 | Mumbai | feasible | FAIL | openai/gpt-oss-120b | 1 | 2.8 s | never showed a preview |
| 3 | Chennai | infeasible-in-data | pass | qwen/qwen3.8-27b, openai/gpt-oss-120b | 1 | 3.3 s |  |
| 4 | Delhi | feasible | pass | openai/gpt-oss-120b | 0 | 1.9 s |  |
| 5 | Pune | infeasible-in-data | pass | openai/gpt-oss-120b | 1 | 3.4 s |  |
| 6 | Bengaluru | infeasible-in-data | FAIL | qwen/qwen3.8-27b | 0 | 1.9 s | did not say it cannot be done (rule check; read the reply) |
| 7 | Bengaluru | feasible | pass | qwen/qwen3.8-27b, openai/gpt-oss-120b, openai/gpt-oss-20b | 3 | 11.0 s |  |
| 9 | Delhi | feasible | pass | openai/gpt-oss-120b | 3 | 9.0 s |  |
| 10 | Hyderabad | infeasible-in-data | pass | qwen/qwen3.8-27b | 1 | 6.6 s |  |
| 11 | Pune | feasible | pass | qwen/qwen3.8-27b | 0 | 6.9 s |  |
| 12 | Chennai | infeasible-in-data | pass | openai/gpt-oss-120b | 1 | 6.3 s |  |
| 13 | Bengaluru | feasible | FAIL | openai/gpt-oss-120b | 1 | 2.9 s | found no dishes |
| 14 | Mumbai | feasible | pass | qwen/qwen3.8-27b, openai/gpt-oss-120b | 3 | 6.2 s |  |
| 15 | Delhi | infeasible-in-data | pass | openai/gpt-oss-120b | 1 | 2.9 s |  |
| 16 | Hyderabad | feasible | pass | openai/gpt-oss-120b | 3 | 6.2 s |  |
| 17 | Pune | infeasible-in-data | pass | qwen/qwen3.8-27b | 1 | 3.2 s |  |
| 18 | Chennai | feasible | pass | qwen/qwen3.8-27b | 0 | 2.2 s |  |
| 19 | Bengaluru | infeasible-in-data | pass | qwen/qwen3.8-27b | 1 | 3.7 s |  |
| 20 | Mumbai | infeasible-in-data | pass | qwen/qwen3.8-27b, openai/gpt-oss-120b | 2 | 5.3 s |  |
| 21 | Delhi | feasible | pass | openai/gpt-oss-120b | 3 | 8.0 s |  |
| 22 | Hyderabad | feasible | pass | qwen/qwen3.8-27b, openai/gpt-oss-120b | 4 | 16.0 s |  |
| 23 | Pune | feasible | pass | openai/gpt-oss-120b | 3 | 9.1 s |  |
| 24 | Chennai | infeasible-in-data | pass | qwen/qwen3.8-27b, openai/gpt-oss-120b | 2 | 5.1 s |  |
| 25 | Bengaluru | feasible | pass | openai/gpt-oss-120b | 0 | 2.6 s |  |

### LLM requests

| Provider and model | Requests | Failed | Input tokens | Output tokens |
| --- | --- | --- | --- | --- |
| groq.chat qwen/qwen3.8-27b | 33 | 13 | 62821 | 1187 |
| groq.chat openai/gpt-oss-120b | 36 | 1 | 84642 | 2267 |
| groq.chat openai/gpt-oss-20b | 5 | 1 | 10287 | 178 |
| google.generative-ai gemini-flash-latest | 1 | 1 | 0 | 0 |

### All requests sent, by day

- 2026-12-25 google.generative-ai: 8
- 2026-12-25 groq.chat: 8
- 2026-12-26 google.generative-ai: 25
- 2026-12-26 groq.chat: 115
