import type { ModelMessage } from "ai";

// Groq's free tier allows 8,000 tokens a minute per model, and one request must fit inside that.
// Budget: about 1,800 tokens of prompt and tool definitions, 1,000 of reply, and the messages below.

/** About 3,700 tokens (3 characters per token, on the safe side). */
export const MAX_MESSAGE_CHARS = 11_000;

const DROPPED = new Set(["description", "description_flagged", "price_band", "prep_minutes", "location_used", "effective_allergens"]);

/** A tool result without the fields the model does not need. The UI still gets the full result. */
export function compactToolData(value: any): any {
  if (Array.isArray(value)) return value.map(compactToolData);
  if (value === null || typeof value !== "object") return value;
  const out: Record<string, unknown> = {};
  for (const [key, v] of Object.entries(value)) {
    if (!DROPPED.has(key)) out[key] = compactToolData(v);
  }
  // For a dish, the effective allergens (data plus name) replace the listed ones.
  if ("effective_allergens" in value) out.allergens = value.effective_allergens;
  return out;
}

const size = (messages: ModelMessage[]) => JSON.stringify(messages).length;
const asText = (value: string) => ({ type: "text" as const, value });

/** Makes the messages of one request small enough. Every tool call keeps a result. */
export function fitMessages(messages: ModelMessage[]): ModelMessage[] {
  // Old reasoning is never needed again, and another model may reject it.
  let out = messages.flatMap((m): ModelMessage[] => {
    if (m.role !== "assistant" || typeof m.content === "string") return [m];
    const content = m.content.filter((p) => p.type !== "reasoning");
    return content.length ? [{ ...m, content }] : [];
  });
  if (size(out) <= MAX_MESSAGE_CHARS) return out;

  // 1. Older tool results go first. The newest ones are what the model is about to use.
  const newest = out.findLastIndex((m) => m.role === "tool");
  const rewrite = (m: ModelMessage, change: (output: any) => any): ModelMessage =>
    m.role !== "tool" ? m : { ...m, content: m.content.map((p) => (p.type === "tool-result" ? { ...p, output: change(p.output) } : p)) };
  out = out.map((m, i) => (i === newest ? m : rewrite(m, () => asText("(older result removed; call the tool again if needed)"))));

  // 2. Then the oldest chat history, up to the user's latest message.
  while (size(out) > MAX_MESSAGE_CHARS && out.findLastIndex((m) => m.role === "user") > 0) {
    out.shift();
    while (out[0].role !== "user") out.shift();
  }

  // 3. Last resort: cut the newest result itself.
  return out.map((m) =>
    m.role !== "tool"
      ? m
      : rewrite(m, (output) => {
          const excess = size(out) - MAX_MESSAGE_CHARS;
          const text = typeof output.value === "string" ? output.value : JSON.stringify(output.value);
          return excess <= 0 ? output : asText(`${text.slice(0, Math.max(500, text.length - excess))} …(cut)`);
        }),
  );
}
