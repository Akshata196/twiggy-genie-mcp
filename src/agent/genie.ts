import { createMCPClient } from "@ai-sdk/mcp";
import { isStepCount, streamText, type ToolSet } from "ai";
import type { LanguageModelV4 } from "@ai-sdk/provider";
import { addMessage, loadGate, loadHistory, saveGate } from "../services/conversations";
import { listOrders } from "../services/orders";
import { runCartEdit, runMoreFood } from "./cartEdit";
import { actionClaims, looksRaw } from "./claims";
import { constraintsOf, hintDishes, resultDishes, type Offered } from "./dishes";
import { compactToolData, fitMessages } from "./fit";
import { applyToolResult, EMPTY_GATE, markShown, placeArgs } from "./gate";
import { addFacts, emptyFacts, mergeFacts, ungroundedClaims } from "./grounding";
import { asksCartChange, cartEdit, isPlaceOrder, isShowRequest, moreFood, offeredIn, orderQuestion, pickFromOffer, requestedFilters } from "./intents";
import { systemPrompt } from "./prompts";
import {
  asksToConfirm, dishListText, emptyCartText, fallbackText, failedText, isHinglish, notDoneText, nothingReadyText,
  ordersFailedText, ordersText, placedText, previewText, relabelAllergies, secondText, whichText,
} from "./templates";
import { isClearYes } from "./yes";

// One chat turn: the model loop, with the tools of our own /mcp endpoint and the user's own token.

export type GenieEvent =
  | { type: "conversation"; id: string }
  | { type: "text"; delta: string }
  | { type: "tool_call"; name: string; args: unknown }
  | { type: "tool_result"; name: string; ok: boolean; data: unknown }
  | { type: "cards"; dishes: Offered[] } // dishes the reply is about, shown with Add buttons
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
// What a retry, or a "show me" request, may call. A retry may also use add_to_cart if the user asked for a change.
const READ_TOOLS = ["search_restaurants", "get_menu", "view_cart", "track_order"];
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
  return [...resultDishes(data), ...hintDishes(data)].slice(0, 15).map((d) => `${d.dish_id} ${d.name} ₹${d.price}`);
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
  const done = { cart: false, placed: false, cancelled: false, orders: false };
  let found: Offered[] = []; // dishes this turn's searches and menus showed
  let listed: Offered[] = []; // the top ones of the last search, for "show me"
  let offer: Offered[] = []; // what this reply offers, for a "yes" in the next turn
  const hinglish = isHinglish(message);
  const filters = requestedFilters(message);
  const cards = (dishes: Offered[]) => {
    if (dishes.length) emit({ type: "cards", dishes: dishes.slice(0, 3) });
  };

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
      // What the message asks for applies to every search, whatever the model sent.
      if (SEARCH_TOOLS.includes(name)) {
        const { diet, ...limits } = filters;
        callArgs = { ...callArgs, ...limits, ...(diet && !callArgs?.diet ? { diet } : {}) };
      }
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
      if (name === "add_to_cart" && ok) done.cart = true;
      if (["place_order", "track_order"].includes(name) && ok) done.placed = true;
      if ((name === "cancel_order" && ok) || (name === "track_order" && data?.status === "CANCELLED")) done.cancelled = true;
      if (["place_order", "track_order", "cancel_order"].includes(name) && (ok || data?.error?.code === "ORDER_NOT_FOUND")) done.orders = true;
      if (SEARCH_TOOLS.includes(name) && ok) {
        const a = callArgs as Record<string, unknown>;
        // A price limit is kept as a budget only if it is the user's own number.
        const stated = typeof a.max_price === "number" && message.includes(String(a.max_price)) ? a.max_price : undefined;
        const limits = constraintsOf(data, stated);
        const dishes = [...resultDishes(data), ...hintDishes(data)].map((d) => ({ ...d, ...limits }));
        found = [...found, ...dishes];
        listed = resultDishes(data).slice(0, 3).map((d) => ({ ...d, ...limits }));
      }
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

    /** Code previews the cart and writes the reply. */
    const preview_ = async () => {
      const { ok, data } = await run("preview_order", {});
      say(ok ? previewText(data, hinglish) : failedText(data?.error, hinglish));
    };

    const question = args ? null : orderQuestion(message);
    const picked = args ? null : pickFromOffer(message, history.offer);
    // A small cart change that code can do, if there is a cart to change.
    const more = args || question || picked ? null : moreFood(message);
    const edit = args || question || picked || more ? null : cartEdit(message);
    const current = edit || more ? await run("view_cart", {}) : null;

    if (args) {
      // A clear yes to a shown preview: code places the order. The model is not asked at all.
      const { ok, data } = await run("place_order", args);
      if (ok) say(placedText(data.order, hinglish));
      else if (gate.confirmTotal !== null) say(secondText(gate.confirmTotal, data.error.details.reasons, hinglish));
      else {
        say(failedText(data?.error, hinglish));
        if (String(data?.error?.code).startsWith("CONFIRMATION_")) await nothingReady();
      }
    } else if (question === "past") {
      const res = await listOrders(userId);
      if (res.ok) addFacts(facts, res.orders.slice(0, 5));
      say(res.ok ? ordersText(res.orders.slice(0, 5), hinglish) : ordersFailedText(hinglish));
    } else if (question === "latest") {
      const { ok, data } = await run("track_order", {});
      if (ok) say(ordersText([data.order], hinglish));
      else say(data?.error?.code === "ORDER_NOT_FOUND" ? ordersText([], hinglish) : ordersFailedText(hinglish));
    } else if (isPlaceOrder(message)) {
      const { ok, data } = await run("view_cart", {});
      if (ok && data.empty) say(emptyCartText(hinglish));
      else if (ok) await preview_();
      else say(failedText(data?.error, hinglish));
    } else if (isClearYes(message) && asksToConfirm(history.messages.findLast((m) => m.role === "assistant")?.content ?? "")) {
      await nothingReady();
    } else if (more && current?.ok && !current.data.empty) {
      offer = await runMoreFood(more.item, filters, current.data, { run, preview: preview_, say, hinglish });
      cards(offer);
    } else if (edit && current?.ok && !current.data.empty) {
      offer = await runCartEdit(edit, current.data, { run, preview: preview_, say, hinglish });
    } else if (picked && picked.length > 1) {
      offer = picked;
      say(whichText(picked, hinglish));
    } else if (picked) {
      // The user accepted an offered dish: code adds and previews it. The model is not asked.
      const { dish_id, avoid_allergens, diet, budget, replace, more } = picked[0];
      const cart = await run("view_cart", {});
      // Already there (for example added with the card's button): only preview, never add it twice.
      if (!more && cart.ok && cart.data.lines.some((l: any) => l.dish_id === dish_id)) await preview_();
      else {
        const added = await run("add_to_cart", { dish_id, avoid_allergens, diet, budget, ...(replace ? { replace_cart: true } : {}) });
        if (added.ok) await preview_();
        else say(failedText(added.data?.error, hinglish));
      }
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

      const showing = isShowRequest(message);
      const only = (names: string[]) => Object.fromEntries(Object.entries(tools).filter(([name]) => names.includes(name))) as ToolSet;
      const retryTools = only(asksCartChange(message) && !showing ? [...READ_TOOLS, "add_to_cart"] : READ_TOOLS);

      const messages = [...history.messages, { role: "user" as const, content: message }];
      /** Runs the model. Tool steps stream live; its text is returned, not sent, until it is checked. */
      const reply = async (prompt: typeof messages, first: "any" | "search" | null, allowed: ToolSet) => {
        let draft = "";
        const result = streamText({
          model: input.model,
          instructions: systemPrompt({ seen: history.seen, hinglish }),
          messages: prompt,
          tools: allowed,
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
      let falseAction = false; // the last draft claimed something no tool call did
      const check = (draft: string) => {
        const actions = actionClaims(draft, done);
        falseAction = actions.length > 0;
        const claims = [...ungroundedClaims(draft, mergeFacts([...history.facts, facts]), { userText, ordered }), ...actions, ...(looksRaw(draft) ? ["raw tool output"] : [])];
        if (claims.length) emit({ type: "ungrounded", claims });
        // A Hinglish answer to an English message is replaced too.
        return claims.length === 0 && (hinglish || !isHinglish(draft));
      };
      /** Code writes the reply when there is a preview, or a changed cart to preview. */
      const codeReplies = () => needsPreview || !!(preview && gate.confirmationId);

      let draft = await reply(messages, FOOD.test(message) && !NOT_NEW_FOOD.test(message) ? "search" : null, showing ? only(READ_TOOLS) : tools);
      /** "Show me options": code lists up to 3 dishes from the result. */
      const listing = () => showing && listed.length > 0 && !codeReplies();
      if (!failed && !codeReplies() && !listing()) {
        const announced = toolCalls === 0 && ANNOUNCES.test(draft);
        if (!check(draft) || announced) {
          const retry = [...messages, { role: "assistant" as const, content: draft || "…" }, { role: "user" as const, content: `Do that now by calling the tool, and answer only from its result, in ${hinglish ? "Hinglish" : "English"}.` }];
          draft = await reply(retry as typeof messages, "any", retryTools);
          if (!failed && !codeReplies() && !listing() && !check(draft)) draft = "";
        }
      }

      if (!failed) {
        // The model changed the cart and stopped: code previews it, so there is something to say yes to.
        if (needsPreview) await preview_();
        else if (preview && gate.confirmationId) say(previewText(preview, hinglish));
        else if (listing()) {
          offer = listed;
          say(dishListText(listed, hinglish));
          cards(offer);
        } else {
          // Allergies in a cart or order summary are what was checked, not what the food holds.
          if (/\b(total|your (cart|order))\b/i.test(draft)) draft = relabelAllergies(draft);
          say(draft.trim() || (falseAction ? notDoneText(hinglish) : fallbackText(hinglish, missing)));
          // Dishes the reply names are on offer: from this turn, or seen earlier.
          const earlier = history.offer.filter((d) => !found.some((f) => f.dish_id === d.dish_id));
          if (!done.cart) {
            offer = offeredIn(draft, [...found, ...earlier]);
            // Cards only for dishes this turn's own search found.
            cards(offer.filter((d) => found.some((f) => f.dish_id === d.dish_id)));
          }
        }
      }
    }
  } catch (err) {
    console.error("genie turn failed:", err instanceof Error ? err.name : "unknown");
    failed = true;
  } finally {
    await mcp.close();
  }

  await addMessage(userId, conversationId, "assistant", text, seen, facts, offer);
  // A failed turn showed nothing: keep the old preview, unless a tool already changed things.
  if (!failed) await saveGate(userId, conversationId, markShown(gate));
  else if (gateTouched) await saveGate(userId, conversationId, gate);

  emit(failed ? { type: "error", message: "Genie could not finish that reply. Please try again in a minute." } : { type: "done" });
}
