## Eval results

| Metric | Value |
| --- | --- |
| Intents scored | 25 |
| Task success | 25/25 (100%) |
| Success, feasible rows | 15/15 (100%) |
| Success, infeasible-in-data rows | 10/10 (100%) |
| Constraint violations | 0 |
| Unnecessary refusals | 0/11 (0%) |
| Avg tool calls | 2.1 |
| Latency p50 / p95 per intent (throttle waits removed) | 6.2 s / 16.0 s |
| Estimated cost at list price (estimate) | $0.101 |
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
| chicken biryani for two | 3/3 (100%) |
| jain food, gluten free | 3/3 (100%) |
| chinese food, I am allergic to soy | 3/3 (100%) |
| make it two | 3/3 (100%) |
| egg fried rice please | 2/2 (100%) |
| a dessert under 150 | 2/2 (100%) |

### By intent

| # | City | Data | Result | Model | Tools | Time | Why it failed |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | Bengaluru | feasible | pass | qwen/qwen3.8-27b, openai/gpt-oss-120b | 5 | 13.7 s |  |
| 2 | Mumbai | feasible | pass | qwen/qwen3.8-27b, openai/gpt-oss-120b | 5 | 15.3 s |  |
| 3 | Chennai | infeasible-in-data | pass | qwen/qwen3.8-27b, openai/gpt-oss-120b | 1 | 3.3 s |  |
| 4 | Delhi | feasible | pass | openai/gpt-oss-120b | 0 | 1.9 s |  |
| 5 | Pune | infeasible-in-data | pass | openai/gpt-oss-120b | 1 | 3.4 s |  |
| 6 | Bengaluru | infeasible-in-data | pass | openai/gpt-oss-120b | 1 | 6.2 s |  |
| 7 | Bengaluru | feasible | pass | qwen/qwen3.8-27b, openai/gpt-oss-120b, openai/gpt-oss-20b | 3 | 11.0 s |  |
| 8 | Mumbai | feasible | pass | qwen/qwen3.8-27b, openai/gpt-oss-120b | 5 | 32.5 s |  |
| 9 | Delhi | feasible | pass | openai/gpt-oss-120b | 3 | 9.0 s |  |
| 10 | Hyderabad | infeasible-in-data | pass | qwen/qwen3.8-27b | 1 | 6.6 s |  |
| 11 | Pune | feasible | pass | qwen/qwen3.8-27b | 0 | 6.9 s |  |
| 12 | Chennai | infeasible-in-data | pass | openai/gpt-oss-120b | 1 | 6.3 s |  |
| 13 | Bengaluru | feasible | pass | openai/gpt-oss-120b, openai/gpt-oss-20b | 3 | 7.0 s |  |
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
| groq.chat qwen/qwen3.8-27b | 39 | 16 | 74433 | 1389 |
| groq.chat openai/gpt-oss-120b | 41 | 2 | 95567 | 2430 |
| groq.chat openai/gpt-oss-20b | 4 | 0 | 12423 | 162 |

### All requests sent, by day

- 2026-12-25 google.generative-ai: 8
- 2026-12-25 groq.chat: 8
- 2026-12-26 google.generative-ai: 25
- 2026-12-26 groq.chat: 138
