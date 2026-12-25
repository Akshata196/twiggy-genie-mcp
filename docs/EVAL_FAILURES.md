# Eval failures

Real failures only: symptom, root cause, fix, before/after numbers. No entries yet (evals start in Phase 4/5).

## Phase 1
No agent evals yet. Test-writing mistakes caught while running (not product failures):
- I assumed a dish priced exactly ₹200 existed for the "exactly ₹2,000" test. Data check: the only price that divides 2,000 with quantity ≤ 20 is ₹100. Test changed to ₹100 × 20; I also assumed dishes priced ₹101-103 existed (there are none), so the "over 2,000" case uses any dish above ₹100 × 20.
