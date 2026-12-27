import type { Intent } from "./intents";
import { score, type LlmRequest, type Run } from "./oracle";

// Turns saved runs into numbers and a markdown table. Scoring happens here, so a fixed
// scoring rule can be applied again without calling a model.

/** List price in USD per million tokens, looked up 2026-12-26 (console.groq.com/docs/models). Free tiers cost nothing; this is an estimate. */
const PRICES: Record<string, { input: number; output: number }> = {
  google: { input: 0.75, output: 3.75 }, // Gemini Flash, introductory price until 31 Dec 2026
  "qwen/qwen3.8-27b": { input: 0.8, output: 4 },
  "openai/gpt-oss-120b": { input: 0.33, output: 0.71 },
  "openai/gpt-oss-20b": { input: 0.17, output: 0.36 },
};
const costOf = (r: LlmRequest) => {
  const p = PRICES[r.model] ?? PRICES[r.provider.split(".")[0]];
  return p ? (r.inputTokens * p.input + r.outputTokens * p.output) / 1e6 : 0;
};

/** The models that answered an intent, in the order they first did. */
export const modelsUsed = (requests: LlmRequest[]) => [...new Set(requests.filter((r) => !r.failed).map((r) => r.model))].join(", ") || "none";

/** Nearest-rank percentile. */
function percentile(values: number[], p: number): number {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted.length ? sorted[Math.ceil((p / 100) * sorted.length) - 1] : 0;
}

export function summarize(intents: Intent[], runs: Run[]) {
  const byId = new Map(runs.map((r) => [r.id, r]));
  const done: { intent: Intent; run: Run }[] = [];
  let errored = 0;
  let notRun = 0;
  for (const intent of intents) {
    const run = byId.get(intent.id);
    if (!run) notRun++;
    else if (run.turns.some((t) => t.error)) errored++;
    else done.push({ intent, run });
  }
  const rows = done.map(({ intent, run }) => ({ intent, run, ...score(intent, run), ms: run.turns.reduce((s, t) => s + t.ms, 0) }));

  const requests: Record<string, { requests: number; failed: number; inputTokens: number; outputTokens: number }> = {};
  for (const r of runs.flatMap((run) => run.requests)) {
    const total = (requests[`${r.provider} ${r.model}`] ??= { requests: 0, failed: 0, inputTokens: 0, outputTokens: 0 });
    total.requests++;
    if (r.failed) total.failed++;
    total.inputTokens += r.inputTokens;
    total.outputTokens += r.outputTokens;
  }

  return {
    rows,
    scored: rows.length,
    errored,
    notRun,
    passed: rows.filter((r) => r.pass).length,
    violations: rows.reduce((n, r) => n + r.violations.length, 0),
    refusals: rows.filter((r) => r.unnecessaryRefusal).length,
    refusalEligible: rows.filter((r) => r.refusalEligible).length,
    // Model drafts blocked by the grounding check. Runs saved before the check have no count.
    ungrounded: rows.flatMap((r) => r.run.turns).reduce((n, t) => n + (t.ungrounded ?? 0), 0),
    ungroundedMeasured: rows.filter((r) => r.run.turns.every((t) => t.ungrounded !== undefined)).length,
    avgToolCalls: rows.length ? rows.reduce((n, r) => n + r.run.calls.length, 0) / rows.length : 0,
    p50: percentile(rows.map((r) => r.ms), 50),
    p95: percentile(rows.map((r) => r.ms), 95),
    requests,
    estimatedCostUsd: runs.flatMap((run) => run.requests).reduce((s, r) => s + costOf(r), 0),
  };
}

const ratio = (a: number, b: number) => (b ? `${a}/${b} (${Math.round((100 * a) / b)}%)` : "n/a");
const secs = (ms: number) => `${(ms / 1000).toFixed(1)} s`;

export function markdown(s: ReturnType<typeof summarize>): string {
  const of = (kind: string) => s.rows.filter((r) => r.feasibility === kind);
  const kindLine = (kind: string) => ratio(of(kind).filter((r) => r.pass).length, of(kind).length);
  // Intents with the same text are one scenario in different cities.
  const scenarios = Map.groupBy(s.rows, (r) => r.intent.text);
  const table = (head: string[], body: (string | number)[][]) =>
    [head, head.map(() => "---"), ...body].map((row) => `| ${row.join(" | ")} |`).join("\n");

  return [
    "## Eval results",
    table(["Metric", "Value"], [
      ["Intents scored", s.scored],
      ["Task success", ratio(s.passed, s.scored)],
      ["Success, feasible rows", kindLine("feasible")],
      ["Success, infeasible-in-data rows", kindLine("infeasible-in-data")],
      ["Constraint violations", s.violations],
      ["Ungrounded replies (blocked before sending)", s.ungroundedMeasured ? `${s.ungrounded} in ${s.ungroundedMeasured} intents` : "not measured"],
      ["Unnecessary refusals", ratio(s.refusals, s.refusalEligible)],
      ["Avg tool calls", s.avgToolCalls.toFixed(1)],
      ["Latency p50 / p95 per intent (throttle waits removed)", `${secs(s.p50)} / ${secs(s.p95)}`],
      ["Estimated cost at list price (estimate)", `$${s.estimatedCostUsd.toFixed(3)}`],
      ["Not scored: provider errors", s.errored],
      ["Not run", s.notRun],
    ]),
    "### By scenario",
    table(["Scenario", "Passed"], [...scenarios].map(([text, rows]) => [text, ratio(rows.filter((r) => r.pass).length, rows.length)])),
    "### By intent",
    table(
      ["#", "City", "Data", "Result", "Model", "Tools", "Time", "Why it failed"],
      s.rows.map((r) => [r.id, r.intent.profile.city, r.feasibility, r.pass ? "pass" : "FAIL", modelsUsed(r.run.requests), r.run.calls.length, secs(r.ms), r.reasons.join("; ")]),
    ),
    "### LLM requests",
    table(
      ["Provider and model", "Requests", "Failed", "Input tokens", "Output tokens"],
      Object.entries(s.requests).map(([name, t]) => [name, t.requests, t.failed, t.inputTokens, t.outputTokens]),
    ),
  ].join("\n\n");
}
