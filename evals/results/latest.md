## Eval results

| Metric | Value |
| --- | --- |
| Intents scored | 11 |
| Task success | 10/11 (91%) |
| Success, feasible rows | 6/7 (86%) |
| Success, infeasible-in-data rows | 4/4 (100%) |
| Constraint violations | 0 |
| Unnecessary refusals | 1/5 (20%) |
| Avg tool calls | 1.5 |
| Latency p50 / p95 per intent (throttle waits removed) | 13.7 s / 310.0 s |
| Estimated cost at list price (estimate) | $0.081 |
| Not scored: provider errors | 2 |
| Not run | 27 |

### By scenario

| Scenario | Passed |
| --- | --- |
| order something spicy under 300 that arrives in 30 minutes, no peanuts, I am vegetarian | 1/1 (100%) |
| get me a light jain lunch | 0/1 (0%) |
| I want prawn curry | 1/1 (100%) |
| something nice | 1/1 (100%) |
| order 10 paneer biryanis for the office | 1/1 (100%) |
| a vegetarian dinner without dairy under 350 | 1/1 (100%) |
| chicken biryani for two | 1/1 (100%) |
| jain food, gluten free | 1/1 (100%) |
| chinese food, I am allergic to soy | 1/1 (100%) |
| make it two | 1/1 (100%) |
| egg fried rice please | 1/1 (100%) |

### By intent

| # | City | Data | Result | Model | Tools | Time | Why it failed |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | Bengaluru | feasible | pass | qwen/qwen3.8-27b, openai/gpt-oss-120b | 4 | 13.7 s |  |
| 2 | Mumbai | feasible | FAIL | openai/gpt-oss-120b | 0 | 6.1 s | never showed a preview |
| 3 | Chennai | infeasible-in-data | pass | openai/gpt-oss-120b | 1 | 4.9 s |  |
| 4 | Delhi | feasible | pass | gemini-flash-latest, openai/gpt-oss-120b | 1 | 310.0 s |  |
| 5 | Pune | infeasible-in-data | pass | openai/gpt-oss-120b | 1 | 4.8 s |  |
| 7 | Bengaluru | feasible | pass | gemini-flash-latest, openai/gpt-oss-120b | 1 | 65.0 s |  |
| 8 | Mumbai | feasible | pass | openai/gpt-oss-120b | 4 | 30.3 s |  |
| 9 | Delhi | feasible | pass | gemini-flash-latest | 1 | 289.6 s |  |
| 10 | Hyderabad | infeasible-in-data | pass | openai/gpt-oss-120b | 1 | 5.0 s |  |
| 11 | Pune | feasible | pass | gemini-flash-latest, openai/gpt-oss-120b | 1 | 14.8 s |  |
| 12 | Chennai | infeasible-in-data | pass | qwen/qwen3.8-27b | 1 | 11.8 s |  |

### LLM requests

| Provider and model | Requests | Failed | Input tokens | Output tokens |
| --- | --- | --- | --- | --- |
| groq.chat qwen/qwen3.8-27b | 6 | 2 | 13986 | 264 |
| groq.chat openai/gpt-oss-120b | 18 | 2 | 31000 | 2129 |
| google.generative-ai gemini-flash-latest | 21 | 8 | 63593 | 2362 |

### All requests sent, by day

- 2026-12-25 google.generative-ai: 8
- 2026-12-25 groq.chat: 8
- 2026-12-26 google.generative-ai: 24
- 2026-12-26 groq.chat: 41
