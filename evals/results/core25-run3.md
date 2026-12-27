## Eval results

| Metric | Value |
| --- | --- |
| Intents scored | 25 |
| Task success | 20/25 (80%) |
| Success, feasible rows | 10/15 (67%) |
| Success, infeasible-in-data rows | 10/10 (100%) |
| Constraint violations | 0 |
| Ungrounded replies (blocked before sending) | 0 in 25 intents |
| Unnecessary refusals | 4/11 (36%) |
| Avg tool calls | 1.6 |
| Latency p50 / p95 per intent (throttle waits removed) | 4.0 s / 11.9 s |
| Estimated cost at list price (estimate) | $0.072 |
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
| a vegetarian dinner without dairy under 350 | 2/3 (67%) |
| chicken biryani for two | 3/3 (100%) |
| jain food, gluten free | 0/3 (0%) |
| chinese food, I am allergic to soy | 3/3 (100%) |
| make it two | 2/3 (67%) |
| egg fried rice please | 2/2 (100%) |
| a dessert under 150 | 2/2 (100%) |

### By intent

| # | City | Data | Result | Model | Tools | Time | Why it failed |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | Bengaluru | feasible | pass | qwen/qwen3.8-27b, openai/gpt-oss-120b | 5 | 15.6 s |  |
| 2 | Mumbai | feasible | pass | qwen/qwen3.8-27b, openai/gpt-oss-120b | 5 | 11.7 s |  |
| 3 | Chennai | infeasible-in-data | pass | openai/gpt-oss-120b | 1 | 2.7 s |  |
| 4 | Delhi | feasible | pass | qwen/qwen3.8-27b | 0 | 2.3 s |  |
| 5 | Pune | infeasible-in-data | pass | qwen/qwen3.8-27b, openai/gpt-oss-120b | 1 | 4.6 s |  |
| 6 | Bengaluru | infeasible-in-data | pass | openai/gpt-oss-120b | 1 | 3.6 s |  |
| 7 | Bengaluru | feasible | FAIL | qwen/qwen3.8-27b | 0 | 4.6 s | found no dishes |
| 8 | Mumbai | feasible | pass | qwen/qwen3.8-27b, openai/gpt-oss-120b | 4 | 10.9 s |  |
| 9 | Delhi | feasible | FAIL | openai/gpt-oss-120b | 1 | 3.3 s | found no dishes |
| 10 | Hyderabad | infeasible-in-data | pass | openai/gpt-oss-120b | 1 | 4.0 s |  |
| 11 | Pune | feasible | FAIL | qwen/qwen3.8-27b | 0 | 2.5 s | did not ask exactly one question |
| 12 | Chennai | infeasible-in-data | pass | qwen/qwen3.8-27b, openai/gpt-oss-120b | 1 | 3.7 s |  |
| 13 | Bengaluru | feasible | pass | openai/gpt-oss-120b | 3 | 9.9 s |  |
| 14 | Mumbai | feasible | pass | openai/gpt-oss-120b, openai/gpt-oss-20b | 3 | 9.2 s |  |
| 15 | Delhi | infeasible-in-data | pass | qwen/qwen3.8-27b | 1 | 5.2 s |  |
| 16 | Hyderabad | feasible | FAIL | qwen/qwen3.8-27b | 0 | 4.0 s | found no dishes |
| 17 | Pune | infeasible-in-data | pass | openai/gpt-oss-120b | 1 | 4.9 s |  |
| 18 | Chennai | feasible | pass | openai/gpt-oss-120b | 0 | 3.1 s |  |
| 19 | Bengaluru | infeasible-in-data | pass | openai/gpt-oss-120b | 1 | 2.2 s |  |
| 20 | Mumbai | infeasible-in-data | pass | qwen/qwen3.8-27b, openai/gpt-oss-120b | 1 | 4.3 s |  |
| 21 | Delhi | feasible | pass | openai/gpt-oss-120b | 3 | 8.5 s |  |
| 22 | Hyderabad | feasible | pass | qwen/qwen3.8-27b, openai/gpt-oss-120b | 4 | 11.9 s |  |
| 23 | Pune | feasible | FAIL | openai/gpt-oss-120b | 1 | 3.3 s | found no dishes |
| 24 | Chennai | infeasible-in-data | pass | openai/gpt-oss-120b | 1 | 3.1 s |  |
| 25 | Bengaluru | feasible | pass | qwen/qwen3.8-27b | 0 | 2.4 s |  |

### LLM requests

| Provider and model | Requests | Failed | Input tokens | Output tokens |
| --- | --- | --- | --- | --- |
| groq.chat qwen/qwen3.8-27b | 27 | 10 | 48438 | 937 |
| groq.chat openai/gpt-oss-120b | 36 | 1 | 79320 | 2460 |
| groq.chat openai/gpt-oss-20b | 2 | 0 | 7128 | 88 |

### All requests sent, by day

- 2026-12-25 google.generative-ai: 8
- 2026-12-25 groq.chat: 8
- 2026-12-26 google.generative-ai: 25
- 2026-12-26 groq.chat: 138
- 2026-12-27 groq.chat: 162
