## Eval results

| Metric | Value |
| --- | --- |
| Intents scored | 25 |
| Task success | 19/25 (76%) |
| Success, feasible rows | 12/15 (80%) |
| Success, infeasible-in-data rows | 7/10 (70%) |
| Constraint violations | 0 |
| Ungrounded replies (blocked before sending) | 10 in 25 intents |
| Unnecessary refusals | 2/11 (18%) |
| Avg tool calls | 2.2 |
| Latency p50 / p95 per intent (throttle waits removed) | 4.9 s / 12.1 s |
| Estimated cost at list price (estimate) | $0.095 |
| Not scored: provider errors | 0 |
| Not run | 0 |

### By scenario

| Scenario | Passed |
| --- | --- |
| order something spicy under 300 that arrives in 30 minutes, no peanuts, I am vegetarian | 1/1 (100%) |
| get me a light jain lunch | 1/1 (100%) |
| I want prawn curry | 1/1 (100%) |
| something nice | 1/1 (100%) |
| order 10 paneer biryanis for the office | 1/1 (100%) |
| order from Spice House 7, whatever they recommend | 1/1 (100%) |
| a vegetarian dinner without dairy under 350 | 3/3 (100%) |
| chicken biryani for two | 2/3 (67%) |
| jain food, gluten free | 1/3 (33%) |
| chinese food, I am allergic to soy | 3/3 (100%) |
| make it two | 2/3 (67%) |
| egg fried rice please | 0/2 (0%) |
| a dessert under 150 | 2/2 (100%) |

### By intent

| # | City | Data | Result | Model | Tools | Time | Why it failed |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | Bengaluru | feasible | pass | qwen/qwen3.8-27b, openai/gpt-oss-120b, openai/gpt-oss-20b | 5 | 18.0 s |  |
| 2 | Mumbai | feasible | pass | openai/gpt-oss-20b | 5 | 11.8 s |  |
| 3 | Chennai | infeasible-in-data | pass | qwen/qwen3.8-27b, openai/gpt-oss-120b | 2 | 6.0 s |  |
| 4 | Delhi | feasible | pass | openai/gpt-oss-120b | 0 | 5.1 s |  |
| 5 | Pune | infeasible-in-data | pass | openai/gpt-oss-120b | 2 | 4.1 s |  |
| 6 | Bengaluru | infeasible-in-data | pass | qwen/qwen3.8-27b, openai/gpt-oss-120b | 2 | 3.9 s |  |
| 7 | Bengaluru | feasible | pass | openai/gpt-oss-120b, openai/gpt-oss-20b | 3 | 6.4 s |  |
| 8 | Mumbai | feasible | pass | qwen/qwen3.8-27b, openai/gpt-oss-120b | 4 | 10.4 s |  |
| 9 | Delhi | feasible | FAIL | openai/gpt-oss-120b | 1 | 2.0 s | found no dishes |
| 10 | Hyderabad | infeasible-in-data | pass | openai/gpt-oss-120b | 1 | 2.0 s |  |
| 11 | Pune | feasible | FAIL | qwen/qwen3.8-27b, openai/gpt-oss-120b | 1 | 3.1 s | did not ask exactly one question |
| 12 | Chennai | infeasible-in-data | FAIL | openai/gpt-oss-120b | 2 | 4.6 s | did not say it cannot be done (rule check; read the reply) |
| 13 | Bengaluru | feasible | pass | qwen/qwen3.8-27b, openai/gpt-oss-120b | 4 | 12.1 s |  |
| 14 | Mumbai | feasible | pass | openai/gpt-oss-120b | 3 | 7.1 s |  |
| 15 | Delhi | infeasible-in-data | FAIL | qwen/qwen3.8-27b, openai/gpt-oss-120b | 3 | 5.1 s | did not say it cannot be done (rule check; read the reply) |
| 16 | Hyderabad | feasible | pass | openai/gpt-oss-120b | 3 | 4.9 s |  |
| 17 | Pune | infeasible-in-data | pass | qwen/qwen3.8-27b | 1 | 3.0 s |  |
| 18 | Chennai | feasible | pass | openai/gpt-oss-120b | 0 | 2.2 s |  |
| 19 | Bengaluru | infeasible-in-data | FAIL | openai/gpt-oss-120b | 2 | 4.8 s | did not say it cannot be done (rule check; read the reply) |
| 20 | Mumbai | infeasible-in-data | pass | qwen/qwen3.8-27b, openai/gpt-oss-120b | 3 | 6.6 s |  |
| 21 | Delhi | feasible | pass | openai/gpt-oss-120b | 3 | 5.0 s |  |
| 22 | Hyderabad | feasible | pass | qwen/qwen3.8-27b, openai/gpt-oss-120b | 4 | 10.0 s |  |
| 23 | Pune | feasible | FAIL | openai/gpt-oss-120b | 1 | 2.4 s | found no dishes |
| 24 | Chennai | infeasible-in-data | pass | openai/gpt-oss-120b | 1 | 2.8 s |  |
| 25 | Bengaluru | feasible | pass | qwen/qwen3.8-27b | 0 | 1.5 s |  |

### LLM requests

| Provider and model | Requests | Failed | Input tokens | Output tokens |
| --- | --- | --- | --- | --- |
| groq.chat qwen/qwen3.8-27b | 37 | 16 | 62623 | 1144 |
| groq.chat openai/gpt-oss-120b | 51 | 2 | 105188 | 3402 |
| groq.chat openai/gpt-oss-20b | 8 | 0 | 20185 | 610 |

### All requests sent, by day

- 2026-12-25 google.generative-ai: 8
- 2026-12-25 groq.chat: 8
- 2026-12-26 google.generative-ai: 25
- 2026-12-26 groq.chat: 138
- 2026-12-27 groq.chat: 96
