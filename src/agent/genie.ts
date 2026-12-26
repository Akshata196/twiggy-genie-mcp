import { createMCPClient } from "@ai-sdk/mcp";
import { isStepCount, streamText, type ToolSet } from "ai";
import type { LanguageModelV4 } from "@ai-sdk/provider";
import { addMessage, loadGate, loadHistory, saveGate } from "../services/conversations";
import { compactToolData, fitMessages } from "./fit";
import { applyToolResult, EMPTY_GATE, markShown, placeArgs } from "./gate";
import { systemPrompt } from "./prompts";
import { failedText, isHinglish, placedText, previewText, secondText } from "./templates";

// One chat turn: the model loop, with the tools of our own /mcp endpoint and the user's own token.

export type GenieEvent =
  | { type: "conversation"; id: string }
  | { type: "text"; delta: string }
  | { type: "tool_call"; name: string; args: unknown }
  | { type: "tool_result"; name: string; ok: boolean; data: unknown }
  | { type: "done" }
  | { type: "error"; message: string };

export interface TurnInput {
  userId: string;
  token: string;
  conversationId: string; // already checked to belong to userId
  message: string;
  model: LanguageModelV4;
  mcpUrl: string;
  fetch?: typeof fetch; // tests pass the /mcp handler directly
  signal?: AbortSignal;
  emit: (event: GenieEvent) => void;
}

const MAX_STEPS = 10;
const MAX_REPLY_TOKENS = 1024; // counted against the per-minute limit, so keep it small
// "Let me search." with no tool call after it: the model announced an action and stopped.
const ANNOUNCES = /\b(let me|i'll|i will|i need to)\b[^.?!]*\b(search|look|check|find)/i;
const CHANGES_GATE = ["add_to_cart", "preview_order", "place_order"];

/** The JSON a tool returned: structuredContent on success, the error envelope in the text otherwise. */
function toolData(result: any): any {
  if (result?.structuredContent) return result.structuredContent;
  try {
    return JSON.parse(result?.content?.[0]?.text);
  } catch {
    return null;
  }
}

/** "D0001 Paneer Tikka 220" lines, so "add the second one" still works in the next turn. */
function dishNotes(data: any): string[] {
  const dishes: any[] = [...(data?.dishes ?? []), ...(data?.restaurants ?? []).flatMap((r: any) => r.matching_dishes ?? [])];
  return dishes.slice(0, 15).map((d) => `${d.dish_id ?? d.id} ${d.name} ₹${d.price}`);
}

export async function runGenieTurn(input: TurnInput): Promise<void> {
  const { userId, conversationId, message, emit } = input;
  emit({ type: "conversation", id: conversationId });

  const history = await loadHistory(userId, conversationId);
  const saved = await loadGate(userId, conversationId);
  const args = placeArgs(saved, message); // decided in code, before the model runs
  await addMessage(userId, conversationId, "user", message);

  // An id lives for one reply: the turn starts locked, and only this turn's results can set it again.
  let gate = EMPTY_GATE;
  let gateTouched = false;
  let text = "";
  let failed = false;
  const seen: string[] = [];
  let needsPreview = false; // the cart changed and nothing has previewed it since
  let preview: any = null;
  let toolCalls = 0;
  const hinglish = isHinglish(message);

  const say = (line: string) => {
    const delta = text ? `\n\n${line}` : line;
    text += delta;
    emit({ type: "text", delta });
  };

  const mcp = await createMCPClient({
    transport: { type: "http", url: input.mcpUrl, headers: { authorization: `Bearer ${input.token}` }, fetch: input.fetch },
  });
  try {
    const all = (await mcp.tools()) as ToolSet;

    /** One MCP tool call, from the model or from code: traced, and fed to the gate. */
    const run = async (name: string, callArgs: any, options: any = { toolCallId: `code-${name}`, messages: [] }) => {
      toolCalls++;
      emit({ type: "tool_call", name, args: callArgs });
      const result: any = await all[name].execute!(callArgs, options);
      const ok = !result?.isError;
      const data = toolData(result);
      gate = applyToolResult(gate, name, ok, data);
      if (CHANGES_GATE.includes(name) && (ok || name === "place_order")) gateTouched = true;
      if (name === "add_to_cart" && ok) needsPreview = !data.empty;
      if (name === "preview_order") {
        needsPreview = false;
        preview = ok ? data : null;
      }
      if (ok) seen.push(...dishNotes(data));
      emit({ type: "tool_result", name, ok, data });
      return { result, ok, data };
    };

    if (args) {
      // A clear yes to a shown preview: code places the order. The model is not asked at all.
      const { ok, data } = await run("place_order", args);
      if (ok) say(placedText(data.order, hinglish));
      else if (gate.confirmTotal !== null) say(secondText(gate.confirmTotal, data.error.details.reasons, hinglish));
      else say(failedText(data?.error, hinglish));
    } else {
      // The model never gets place_order.
      const tools: ToolSet = {};
      for (const [name, t] of Object.entries(all)) {
        if (name === "place_order") continue;
        tools[name] = {
          ...t,
          // The model reads a shorter copy of each result (see fit.ts).
          toModelOutput: ({ output }: { output: any }) => {
            const data = toolData(output);
            return { type: "text" as const, value: data ? JSON.stringify(compactToolData(data)) : String(output?.content?.[0]?.text ?? "") };
          },
          execute: async (modelArgs: any, options: any) => (await run(name, modelArgs, options)).result,
        } as ToolSet[string];
      }

      const messages = [...history.messages, { role: "user" as const, content: message }];
      const reply = async (prompt: typeof messages, forceTool: boolean) => {
        const result = streamText({
          model: input.model,
          instructions: systemPrompt({ seen: history.seen }),
          messages: prompt,
          tools,
          prepareStep: ({ messages, stepNumber }) => ({
            messages: fitMessages(messages),
            ...(forceTool && stepNumber === 0 ? { toolChoice: "required" as const } : {}),
          }),
          maxOutputTokens: MAX_REPLY_TOKENS,
          stopWhen: isStepCount(MAX_STEPS),
          maxRetries: 0, // the model chain handles retries
          abortSignal: input.signal,
          onError: () => {}, // handled below; the default would print the whole request
        });
        for await (const part of result.stream) {
          if (part.type === "text-delta") {
            text += part.text;
            emit({ type: "text", delta: part.text });
          } else if (part.type === "error" || part.type === "abort") {
            failed = true;
          }
        }
      };

      await reply(messages, false);
      if (!failed && toolCalls === 0 && ANNOUNCES.test(text)) {
        const announced = { role: "assistant" as const, content: text };
        text += "\n\n";
        emit({ type: "text", delta: "\n\n" });
        await reply([...messages, announced, { role: "user" as const, content: "Do that now by calling the tool." }] as typeof messages, true);
      }

      // The model changed the cart and stopped: code previews it, so there is something to say yes to.
      if (!failed && needsPreview) {
        const { ok, data } = await run("preview_order", {});
        say(ok ? previewText(data, hinglish) : failedText(data?.error, hinglish));
      } else if (!failed && preview && gate.confirmationId && text.trim() === "") {
        say(previewText(preview, hinglish));
      }
    }
  } catch (err) {
    console.error("genie turn failed:", err instanceof Error ? err.name : "unknown");
    failed = true;
  } finally {
    await mcp.close();
  }

  await addMessage(userId, conversationId, "assistant", text, seen);
  // A failed turn showed nothing: keep the old preview, unless a tool already changed things.
  if (!failed) await saveGate(userId, conversationId, markShown(gate));
  else if (gateTouched) await saveGate(userId, conversationId, gate);

  emit(failed ? { type: "error", message: "Genie could not finish that reply. Please try again in a minute." } : { type: "done" });
}
