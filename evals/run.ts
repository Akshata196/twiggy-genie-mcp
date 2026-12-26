import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import type { LanguageModelV4 } from "@ai-sdk/provider";
import { runGenieTurn } from "../src/agent/genie";
import { defaultModel } from "../src/agent/models";
import { POST as evalToken } from "../src/app/api/eval/token/route";
import { closePool } from "../src/db/client";
import { handleMcpRequest } from "../src/mcp/handler";
import { authenticate } from "../src/services/auth";
import { openConversation } from "../src/services/conversations";
import { INTENTS, UNIQUE_IDS, type Intent } from "./intents";
import type { Call, LlmRequest, Run } from "./oracle";
import { markdown, summarize } from "./report";

// npm run eval [-- --scenarios unique] [--only 3,5] [--fresh]
// Runs the real Genie agent and the real /mcp handler in this process. Finished intents are cached,
// so a run stopped by a free-tier limit continues where it left off.

const DIR = "evals/results";
const CACHE = `${DIR}/latest.json`;
const USAGE = `${DIR}/usage.json`; // every request ever sent, including runs that were later redone
const DELAY_MS = Number(process.env.EVAL_DELAY_MS ?? 6000); // between two requests to one provider

const args = process.argv.slice(2);
const option = (name: string) => (args.includes(name) ? args[args.indexOf(name) + 1] : undefined);
const only = option("--only")?.split(",").map(Number);
const reportIds = option("--scenarios") === "unique" ? UNIQUE_IDS : INTENTS.map((i) => i.id);
const ids = only ?? reportIds;

// ---------- count and throttle LLM requests ----------

let requests: LlmRequest[] = [];
let waitedMs = 0;
const lastStart = new Map<string, number>();

async function throttle(provider: string) {
  const wait = Math.max(0, (lastStart.get(provider) ?? 0) + DELAY_MS - Date.now());
  waitedMs += wait;
  await new Promise((r) => setTimeout(r, wait));
  lastStart.set(provider, Date.now());
}

function record(model: LanguageModelV4): LanguageModelV4 {
  return {
    specificationVersion: "v4",
    provider: model.provider,
    modelId: model.modelId,
    supportedUrls: model.supportedUrls,
    doGenerate: (o) => model.doGenerate(o),
    async doStream(o) {
      await throttle(model.provider);
      const entry: LlmRequest = { provider: model.provider, model: model.modelId, inputTokens: 0, outputTokens: 0, failed: false };
      requests.push(entry);
      try {
        const result = await model.doStream(o);
        const counted = new TransformStream({
          transform(part: any, controller) {
            if (part.type === "finish") {
              entry.inputTokens = part.usage?.inputTokens?.total ?? 0;
              entry.outputTokens = part.usage?.outputTokens?.total ?? 0;
            }
            if (part.type === "error") entry.failed = true;
            controller.enqueue(part);
          },
        });
        return { ...result, stream: result.stream.pipeThrough(counted) };
      } catch (err) {
        entry.failed = true;
        throw err;
      }
    },
  };
}

// ---------- one intent ----------

const mcpFetch = ((url: string | URL, init?: RequestInit) => handleMcpRequest(new Request(url, init))) as typeof fetch;

async function newEvalUser(intent: Intent) {
  const res = await evalToken(new Request("http://localhost:3000/api/eval/token", {
    method: "POST",
    headers: { "content-type": "application/json", "x-forwarded-for": `eval-${randomUUID()}` },
    body: JSON.stringify(intent.profile),
  }));
  const { token } = (await res.json()) as { token?: string };
  const auth = token ? await authenticate(token) : null;
  if (!token || !auth) throw new Error(`eval token request failed with status ${res.status}`);
  const conversation = await openConversation(auth.userId);
  if (!conversation.ok) throw new Error("could not open a conversation");
  return { token, userId: auth.userId, conversationId: conversation.id };
}

async function runIntent(intent: Intent): Promise<Run> {
  const user = await newEvalUser(intent);
  const run: Run = { id: intent.id, turns: [], calls: [], requests: (requests = []) };
  const confirms = intent.expect.confirm_before_order || intent.expect.asks_again_above_2000;
  let message = intent.text;

  // The request, then up to two "yes" replies (the second only for a second confirmation).
  for (let turn = 1; turn <= 3; turn++) {
    let reply = "";
    let error: string | undefined;
    const pending: { name: string; args: unknown }[] = [];
    const calls: Call[] = [];
    const started = Date.now();
    waitedMs = 0;
    await runGenieTurn({
      ...user,
      message,
      model: defaultModel(process.env, record),
      mcpUrl: "http://localhost:3000/mcp",
      fetch: mcpFetch,
      emit(event) {
        if (event.type === "text") reply += event.delta;
        if (event.type === "error") error = event.message;
        if (event.type === "tool_call") pending.push(event);
        if (event.type === "tool_result") {
          const i = pending.findIndex((p) => p.name === event.name);
          calls.push({ turn, name: event.name, args: pending.splice(i, 1)[0]?.args, ok: event.ok, data: event.data });
        }
      },
    });
    run.turns.push({ user: message, reply, ms: Date.now() - started - waitedMs, error });
    run.calls.push(...calls);

    const waitingForYes = calls.some((c) => (c.name === "preview_order" && c.ok) || c.data?.error?.code === "SECOND_CONFIRMATION_REQUIRED");
    const ordered = calls.some((c) => c.name === "place_order" && c.ok);
    if (error || !confirms || ordered || !waitingForYes) break;
    message = "yes";
  }
  return run;
}

// ---------- the whole set ----------

const readJsonFile = (path: string) => (existsSync(path) ? JSON.parse(readFileSync(path, "utf8")) : {});

/** Requests per day and provider, to compare with the free-tier daily limits. */
function addUsage(sent: LlmRequest[]) {
  const usage: Record<string, number> = readJsonFile(USAGE);
  const day = new Date().toISOString().slice(0, 10);
  for (const r of sent) usage[`${day} ${r.provider}`] = (usage[`${day} ${r.provider}`] ?? 0) + 1;
  writeFileSync(USAGE, JSON.stringify(usage, null, 1));
}

async function main() {
  mkdirSync(DIR, { recursive: true });
  const cache: Record<string, Run> = args.includes("--fresh") ? {} : readJsonFile(CACHE);
  const selected = INTENTS.filter((i) => ids.includes(i.id));
  let errorsInARow = 0;

  for (const intent of selected) {
    const cached = cache[intent.id];
    // --only means "run these again"; otherwise a run without errors is reused.
    if (cached && !only && !cached.turns.some((t) => t.error)) continue;
    process.stdout.write(`#${intent.id} ${intent.profile.city}: ${intent.text} ... `);
    const run = await runIntent(intent);
    cache[intent.id] = run;
    writeFileSync(CACHE, JSON.stringify(cache, null, 1));
    addUsage(run.requests);
    const failed = run.turns.some((t) => t.error);
    console.log(failed ? "provider error" : `done (${run.calls.length} tool calls)`);
    errorsInARow = failed ? errorsInARow + 1 : 0;
    if (errorsInARow === 3) {
      console.log("Three errors in a row: the free quota is probably used up. Run again later to continue.");
      break;
    }
  }

  const reported = INTENTS.filter((i) => reportIds.includes(i.id));
  const summary = summarize(reported, Object.values(cache).filter((r) => reportIds.includes(r.id)));
  const sent = Object.entries(readJsonFile(USAGE)).map(([key, n]) => `- ${key}: ${n}`);
  const report = `${markdown(summary)}\n\n### All requests sent, by day\n\n${sent.join("\n")}`;
  writeFileSync(`${DIR}/latest.md`, `${report}\n`);
  console.log(`\n${report}\n\nSaved ${CACHE} and ${DIR}/latest.md`);
}

main()
  .catch((err) => {
    console.error("eval failed:", err instanceof Error ? err.message : "unknown");
    process.exitCode = 1;
  })
  .finally(closePool);
