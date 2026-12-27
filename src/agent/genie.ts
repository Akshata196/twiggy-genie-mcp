import { createMCPClient } from "@ai-sdk/mcp";
import { isStepCount, streamText, type ToolSet } from "ai";
import type { LanguageModelV4 } from "@ai-sdk/provider";
import { addMessage, loadGate, loadHistory, saveGate } from "../services/conversations";
import { compactToolData, fitMessages } from "./fit";
import { applyToolResult, EMPTY_GATE, markShown, placeArgs } from "./gate";
import { addFacts, emptyFacts, mergeFacts, ungroundedClaims } from "./grounding";
import { systemPrompt } from "./prompts";
import { asksToConfirm, fallbackText, failedText, isHinglish, nothingReadyText, placedText, previewText, secondText } from "./templates";
import { isClearYes } from "./yes";

// One chat turn: the model loop, with the tools of our own /mcp endpoint and the user's own token.

export type GenieEvent =
  | { type: "conversation"; id: string }
  | { type: "text"; delta: string }
  | { type: "tool_call"; name: string; args: unknown }
  | { type: "tool_result"; name: string; ok: boolean; data: unknown }
  | { type: "ungrounded"; claims: string[] } // model text that was blocked, for the eval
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
const SEARCH_TOOLS = ["search_restaurants", "get_menu"];
// A new food request must search again. A message about the cart or an order is not one.
const FOOD = /\b(order|want|get me|show|find|suggest|craving|hungry|dessert|sweet|biryani|pizza|chahiye|dikhao|mangao|mangwao|khana)/i;
const NOT_NEW_FOOD = /\b(cart|remove|cancel|track|status|place|instead|make it|add|preview|it|that|this|first|second|third|same)\b/i;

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
  const facts = emptyFacts(); // what this turn's tool results showed
  let ordered = false; // a tool result in this turn was about a real order
  let missing: { what: string; allergens: string[] } | null = null; // the last search found nothing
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
      if (ok && ["place_order", "track_order", "cancel_order"].includes(name)) ordered = true;
      addFacts(facts, data);
      if (name === "search_restaurants" && ok) {
        const a = callArgs as Record<string, string | undefined>;
        const what = a.dish_query || a.query || a.cuisine || "anything";
        missing = data.restaurants.length ? null : { what, allergens: data.applied_constraints.allergens };
      }
      emit({ type: "tool_result", name, ok, data });
      return { result, ok, data };
    };

    /** A yes to a preview that is no longer valid: code shows the real cart. The model is not asked. */
    const nothingReady = async () => {
      const { ok, data } = await run("view_cart", {});
      say(nothingReadyText(ok ? data : null, hinglish));
    };

    if (args) {
      // A clear yes to a shown preview: code places the order. The model is not asked at all.
      const { ok, data } = await run("place_order", args);
      if (ok) say(placedText(data.order, hinglish));
      else if (gate.confirmTotal !== null) say(secondText(gate.confirmTotal, data.error.details.reasons, hinglish));
      else {
        say(failedText(data?.error, hinglish));
        if (String(data?.error?.code).startsWith("CONFIRMATION_")) await nothingReady();
      }
    } else if (isClearYes(message) && asksToConfirm(history.messages.findLast((m) => m.role === "assistant")?.content ?? "")) {
      await nothingReady();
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
      /** Runs the model. Tool steps stream live; its text is returned, not sent, until it is checked. */
      const reply = async (prompt: typeof messages, first: "any" | "search" | null) => {
        let draft = "";
        const result = streamText({
          model: input.model,
          instructions: systemPrompt({ seen: history.seen, hinglish }),
          messages: prompt,
          tools,
          prepareStep: ({ messages, stepNumber }) => ({
            messages: fitMessages(messages),
            ...(first && stepNumber === 0 ? { toolChoice: "required" as const } : {}),
            ...(first === "search" && stepNumber === 0 ? { activeTools: SEARCH_TOOLS } : {}),
          }),
          maxOutputTokens: MAX_REPLY_TOKENS,
          stopWhen: isStepCount(MAX_STEPS),
          maxRetries: 0, // the model chain handles retries
          abortSignal: input.signal,
          onError: () => {}, // handled below; the default would print the whole request
        });
        for await (const part of result.stream) {
          if (part.type === "text-delta") draft += part.text;
          // Text where a tool call was required is not a failed turn: the check below still judges it.
          else if (part.type === "abort" || (part.type === "error" && (part.error as Error)?.name !== "AI_ToolChoiceViolationError")) failed = true;
        }
        return draft;
      };

      const userText = messages.filter((m) => m.role === "user").map((m) => m.content).join("\n");
      const check = (draft: string) => {
        const claims = ungroundedClaims(draft, mergeFacts([...history.facts, facts]), { userText, ordered });
        if (claims.length) emit({ type: "ungrounded", claims });
        // A Hinglish answer to an English message is replaced too.
        return claims.length === 0 && (hinglish || !isHinglish(draft));
      };
      /** Code writes the reply when there is a preview, or a changed cart to preview. */
      const codeReplies = () => needsPreview || !!(preview && gate.confirmationId);

      let draft = await reply(messages, FOOD.test(message) && !NOT_NEW_FOOD.test(message) ? "search" : null);
      if (!failed && !codeReplies()) {
        const announced = toolCalls === 0 && ANNOUNCES.test(draft);
        if (!check(draft) || announced) {
          const retry = [...messages, { role: "assistant" as const, content: draft || "…" }, { role: "user" as const, content: `Do that now by calling the tool, and answer only from its result, in ${hinglish ? "Hinglish" : "English"}.` }];
          draft = await reply(retry as typeof messages, "any");
          if (!failed && !codeReplies() && !check(draft)) draft = "";
        }
      }

      if (!failed) {
        if (needsPreview) {
          // The model changed the cart and stopped: code previews it, so there is something to say yes to.
          const { ok, data } = await run("preview_order", {});
          say(ok ? previewText(data, hinglish) : failedText(data?.error, hinglish));
        } else if (preview && gate.confirmationId) say(previewText(preview, hinglish));
        else say(draft.trim() || fallbackText(hinglish, missing));
      }
    }
  } catch (err) {
    console.error("genie turn failed:", err instanceof Error ? err.name : "unknown");
    failed = true;
  } finally {
    await mcp.close();
  }

  await addMessage(userId, conversationId, "assistant", text, seen, facts);
  // A failed turn showed nothing: keep the old preview, unless a tool already changed things.
  if (!failed) await saveGate(userId, conversationId, markShown(gate));
  else if (gateTouched) await saveGate(userId, conversationId, gate);

  emit(failed ? { type: "error", message: "Genie could not finish that reply. Please try again in a minute." } : { type: "done" });
}
