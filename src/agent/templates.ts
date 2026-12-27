// Replies written by code from real tool results (placing and previewing), so the model cannot
// claim an order that does not exist. English, or Hinglish if the user's message is Hinglish.

export const isHinglish = (message: string) =>
  /\b(haan|han|ha|kar|karo|theek|thik|hai|mujhe|chahiye|kuch|khana|mangao|mangwao|nahi|wala|aur)\b/i.test(message);

const REASONS: Record<string, [string, string]> = {
  HIGH_VALUE: ["it is over ₹2,000", "total ₹2,000 se zyada hai"],
  OVER_PROFILE_BUDGET: ["it is over your profile budget", "ye aapke profile budget se zyada hai"],
  BUDGET_RAISED: ["you raised the budget", "aapne budget badhaya hai"],
};
const why = (reasons: string[], hi: boolean) => reasons.map((r) => REASONS[r]?.[hi ? 1 : 0] ?? r).join(", ");
const items = (lines: any[]) => lines.map((l) => `- ${l.qty} × ${l.name}: ₹${l.line_total}`).join("\n");

export function previewText(data: any, hi: boolean): string {
  const s = data.summary;
  const out = [`${hi ? "Aapka order" : "Your order"}${s.restaurant ? ` (${s.restaurant.name})` : ""}:`, items(s.lines), `Total: ₹${s.total}`];
  if (s.eta_minutes !== null) out.push(`ETA: ${s.eta_minutes} ${hi ? "minute" : "minutes"}`);
  for (const w of data.warnings ?? []) out.push(`Note: ${w.message}`);
  if (data.requires_second_confirmation) {
    out.push(`${hi ? "Do baar confirm karna hoga" : "This needs a second confirmation"}: ${why(data.second_confirm_reasons, hi)}.`);
  }
  out.push(hi ? 'Order karne ke liye "yes" reply karein.' : 'Reply "yes" to place it.');
  return out.join("\n");
}

export function placedText(order: any, hi: boolean): string {
  const eta = order.eta_minutes === null ? "" : `\nETA: ${order.eta_minutes} ${hi ? "minute" : "minutes"}`;
  return `${hi ? "Order place ho gaya" : "Order placed"}. ID: ${order.id}\n${items(order.items)}\nTotal: ₹${order.total}${eta}`;
}

export function secondText(total: number, reasons: string[], hi: boolean): string {
  return hi
    ? `Order abhi place nahi hua: ${why(reasons, hi)}. Total ₹${total} dobara confirm karein: "yes" reply karein.`
    : `Not placed yet: ${why(reasons, hi)}. Please confirm the total of ₹${total} again: reply "yes" to place it.`;
}

export function failedText(error: any, hi: boolean): string {
  return `${hi ? "Order place nahi hua" : "I could not place or preview the order"}: ${error?.message ?? (hi ? "kuch gadbad hui" : "something went wrong")}`;
}

/** True for a reply from this file that asked the user to say yes: a preview or a second confirmation. */
export const asksToConfirm = (reply: string) => /reply "yes"|"yes" reply/i.test(reply);

/** For a yes to a preview that is no longer valid. `cart` is the real view_cart result, or null if that failed. */
export function nothingReadyText(cart: any, hi: boolean): string {
  const head = hi ? "Abhi order karne ke liye kuch ready nahi hai." : "There is nothing ready to order yet.";
  if (!cart) return head;
  if (cart.empty) return `${head}\n${hi ? "Aapka cart khali hai." : "Your cart is empty."}`;
  const where = cart.restaurant ? ` (${cart.restaurant.name})` : "";
  const ask = hi ? 'Naya preview chahiye to "preview my order" likhein.' : 'Say "preview my order" to get a new preview.';
  return `${head}\n${hi ? "Aapka cart" : "Your cart"}${where}:\n${items(cart.lines)}\nTotal: ₹${cart.total}\n${ask}`;
}

/** Sent instead of model text that failed the grounding check twice. `missing`: the last search found nothing. */
export function fallbackText(hi: boolean, missing?: { what: string; allergens: string[] } | null): string {
  if (missing) {
    const avoid = missing.allergens.length ? ` (${hi ? "bina" : "avoiding"} ${missing.allergens.join(", ")})` : "";
    return hi
      ? `${missing.what} nahi mila jo aapki diet aur allergies ke saath theek ho${avoid}. Kuch order nahi hua.`
      : `I could not find ${missing.what} that fits your diet, allergies and filters${avoid}. Nothing was ordered.`;
  }
  return hi
    ? "Mere jawab mein gadbad thi, isliye nahi dikha raha. Kuch order nahi hua. Please dobara puchein."
    : "My answer did not match the real menu data, so I am not showing it. Nothing was ordered. Please ask again.";
}
