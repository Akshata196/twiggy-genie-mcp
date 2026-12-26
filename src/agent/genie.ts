import { createMCPClient } from "@ai-sdk/mcp";
import { isStepCount, streamText, type ToolSet } from "ai";
import type { LanguageModelV4 } from "@ai-sdk/provider";
import { addMessage, loadGate, loadHistory, saveGate } from "../services/conversations";
import { applyToolResult, EMPTY_GATE, markShown, placeArgs } from "./gate";
import { systemPrompt } from "./prompts";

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
  let placeLeft = args ? 1 : 0;
  let text = "";
  let failed = false;
  const seen: string[] = [];

  const mcp = await createMCPClient({
    transport: { type: "http", url: input.mcpUrl, headers: { authorization: `Bearer ${input.token}` }, fetch: input.fetch },
  });
  try {
    const all = (await mcp.tools()) as ToolSet;
    if (!args) delete all.place_order;

    const tools: ToolSet = {};
    for (const [name, t] of Object.entries(all)) {
      tools[name] = {
        ...t,
        execute: async (modelArgs: any, options: any) => {
          let callArgs = modelArgs;
          if (name === "place_order") {
            // The model's arguments are ignored. One call per yes, and none after the cart moved on.
            if (placeLeft-- <= 0) return { isError: true, content: [{ type: "text", text: "place_order needs a new yes from the user." }] };
            callArgs = args;
          }
          emit({ type: "tool_call", name, args: callArgs });
          const result: any = await t.execute!(callArgs, options);
          const ok = !result?.isError;
          const data = toolData(result);
          gate = applyToolResult(gate, name, ok, data);
          if (CHANGES_GATE.includes(name) && ok) placeLeft = 0;
          if (CHANGES_GATE.includes(name) && (ok || name === "place_order")) gateTouched = true;
          if (ok) seen.push(...dishNotes(data));
          emit({ type: "tool_result", name, ok, data });
          return result;
        },
      } as ToolSet[string];
    }

    const result = streamText({
      model: input.model,
      instructions: systemPrompt({ canPlace: args !== null, seen: history.seen }),
      messages: [...history.messages, { role: "user" as const, content: message }],
      tools,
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
  } catch (err) {
    console.error("genie turn failed:", err instanceof Error ? err.name : "unknown");
    failed = true;
  } finally {
    await mcp.close();
  }

  // Code, not the model, states the exact total when a second yes is needed (or when the model said nothing).
  if (!failed && gate.confirmationId && (gate.confirmTotal !== null || text.trim() === "")) {
    const line = gate.confirmTotal !== null
      ? `\n\nNot placed yet. Please confirm the total of ₹${gate.confirmTotal} again: reply "yes" to place it.`
      : `Your preview is ready. Reply "yes" to place it.`;
    text += line;
    emit({ type: "text", delta: line });
  }

  await addMessage(userId, conversationId, "assistant", text, seen);
  // A failed turn showed nothing: keep the old preview, unless a tool already changed things.
  if (!failed) await saveGate(userId, conversationId, markShown(gate));
  else if (gateTouched) await saveGate(userId, conversationId, gate);

  emit(failed ? { type: "error", message: "Genie could not finish that reply. Please try again in a minute." } : { type: "done" });
}
