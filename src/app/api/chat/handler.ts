import type { LanguageModelV4 } from "@ai-sdk/provider";
import { runGenieTurn, type GenieEvent } from "../../../agent/genie";
import { defaultModel } from "../../../agent/models";
import { makeError } from "../../../core/errors";
import { checkChatLimits, openConversation } from "../../../services/conversations";
import { clientIp, errorResponse, readJson, withUser } from "../_lib/http";

const MAX_MESSAGE_CHARS = 1000;

export interface ChatDeps {
  model?: () => LanguageModelV4;
  fetch?: typeof fetch;
}

/** POST {message, conversation_id?} → a stream of "data: {GenieEvent}" lines (server-sent events). */
export async function handleChat(req: Request, deps: ChatDeps = {}): Promise<Response> {
  return withUser(req, async (userId, token) => {
    const body = await readJson(req);
    if (!body.ok) return body.response;
    const { message, conversation_id } = (body.body ?? {}) as Record<string, unknown>;
    if (typeof message !== "string" || message.trim() === "" || message.length > MAX_MESSAGE_CHARS) {
      return errorResponse(makeError("INVALID_INPUT", `message is required, at most ${MAX_MESSAGE_CHARS} characters.`));
    }
    const limit = await checkChatLimits(clientIp(req));
    if (!limit.ok) return errorResponse(limit.error);
    const conversation = await openConversation(userId, conversation_id);
    if (!conversation.ok) {
      const status = conversation.error.details?.reason === "CONVERSATION_NOT_FOUND" ? 404 : 400;
      return new Response(JSON.stringify({ error: conversation.error }), { status, headers: { "content-type": "application/json" } });
    }
    const model = (deps.model ?? defaultModel)(); // a fresh chain per turn

    const encoder = new TextEncoder();
    const stream = new ReadableStream<Uint8Array>({
      async start(controller) {
        const emit = (event: GenieEvent) => {
          try {
            controller.enqueue(encoder.encode(`data: ${JSON.stringify(event)}\n\n`));
          } catch {
            // the browser went away; the turn still finishes and is saved
          }
        };
        try {
          await runGenieTurn({
            userId, token, conversationId: conversation.id, message: message.trim(), model,
            mcpUrl: new URL("/mcp", req.url).toString(), fetch: deps.fetch, signal: req.signal, emit,
          });
        } catch (err) {
          console.error("chat failed:", err instanceof Error ? err.name : "unknown");
          emit({ type: "error", message: "Something went wrong on the server." });
        }
        try {
          controller.close();
        } catch {
          // already closed by the client
        }
      },
    });
    return new Response(stream, { headers: { "content-type": "text/event-stream; charset=utf-8", "cache-control": "no-store", "x-accel-buffering": "no" } });
  });
}
