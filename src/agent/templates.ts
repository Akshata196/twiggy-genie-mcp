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
  const allergies: string[] = s.constraints?.allergens ?? [];
  if (allergies.length) out.push(`${hi ? "Aapki allergies ke liye check kiya" : "Checked for your allergies"}: ${allergies.join(", ")}`);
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

// Error messages from the tools are written for agents, so the user gets these instead.
const ERRORS: Record<string, [string, string]> = {
  EMPTY_CART: ["your cart is empty. Tell me what you would like to eat.", "aapka cart khali hai. Batayein kya khana hai."],
  DIFFERENT_RESTAURANT: ["one order can only come from one restaurant. Place your current order first, or replace it.", "ek order ek hi restaurant se ho sakta hai. Pehle ye order place karein, ya cart replace karein."],
  BUDGET_EXCEEDED: ["that is over your budget. Remove something, or tell me a new budget.", "ye budget se zyada hai. Kuch hataayein, ya naya budget batayein."],
  ALLERGEN_CONFLICT: ["that dish does not fit your allergies.", "ye dish aapki allergies ke liye theek nahi hai."],
  DIET_CONFLICT: ["that dish does not fit your diet.", "ye dish aapki diet mein nahi aati."],
  RESTAURANT_CLOSED: ["that restaurant cannot take orders right now.", "ye restaurant abhi order nahi le raha."],
  CART_TOO_LARGE: ["the cart would have too many items.", "cart mein bahut zyada items ho jayenge."],
  QUANTITY_INVALID: ["that quantity is not allowed.", "itni quantity allowed nahi hai."],
  CONFIRMATION_EXPIRED: ["that preview expired.", "wo preview expire ho gaya."],
  CONFIRMATION_CART_CHANGED: ["the cart changed since that preview.", "preview ke baad cart badal gaya."],
};

export function failedText(error: any, hi: boolean): string {
  const why = ERRORS[error?.code]?.[hi ? 1 : 0] ?? (hi ? "kuch gadbad hui. Dobara try karein." : "something went wrong. Please try again.");
  return `${hi ? "Ye nahi ho paaya" : "I could not do that"}: ${why}`;
}

export const emptyCartText = (hi: boolean) =>
  hi ? "Aapka cart khali hai. Batayein kya khana hai." : "Your cart is empty. Tell me what you would like to eat.";

const eta = (minutes: number | null, hi: boolean) => (minutes === null ? "" : `, ${minutes} ${hi ? "minute" : "min"}`);
const dishLine = (d: any, hi: boolean) => `**${d.name}** (${d.restaurant}), ₹${d.price}${eta(d.eta_minutes, hi)}`;

export function dishListText(dishes: any[], hi: boolean): string {
  return `${hi ? "Ye options hain" : "Here are some options"}:\n${dishes.map((d) => `- ${dishLine(d, hi)}`).join("\n")}\n${hi ? "Kaunsa add karun?" : "Which one should I add?"}`;
}

export function whichText(dishes: any[], hi: boolean): string {
  return `${hi ? "Kaunsa add karun" : "Which one should I add"}?\n${dishes.map((d) => `- ${dishLine(d, hi)}`).join("\n")}`;
}

export function ordersText(orders: any[], hi: boolean): string {
  if (orders.length === 0) return hi ? "Abhi tak koi order nahi hai." : "There are no orders yet.";
  const line = (o: any) =>
    `- ${o.items.map((i: any) => `${i.qty} × ${i.name}`).join(", ")}${o.restaurant ? ` (${o.restaurant.name})` : ""}: ₹${o.total}, ${o.status.toLowerCase().replaceAll("_", " ")}. ID: ${o.id}`;
  const head = orders.length === 1 ? (hi ? "Aapka order" : "Your order") : hi ? "Aapke orders" : "Your orders";
  return `${head}:\n${orders.map(line).join("\n")}`;
}

export const ordersFailedText = (hi: boolean) =>
  hi ? "Abhi orders check nahi ho paaye. Please dobara puchein." : "I could not check your orders just now. Please ask again.";

export const notDoneText = (hi: boolean) =>
  hi ? "Ye kaam nahi hua: cart ya order mein koi badlav nahi kiya. Please dobara batayein." : "I have not changed your cart or orders. Please tell me again what you would like.";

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

export const emptiedText = (hi: boolean) => (hi ? "Hata diya. Aapka cart khali hai." : "Removed. Your cart is now empty.");

export const notInCartText = (item: string, hi: boolean) =>
  item ? (hi ? `${item} aapke cart mein nahi hai.` : `There is no ${item} in your cart.`) : emptyCartText(hi);

export function whichChangeText(edit: { action: string; qty: number }, lines: any[], hi: boolean): string {
  const say = lines.map((l) => (edit.action === "remove" ? `"remove ${l.name}"` : `"make ${l.name} ${edit.qty}"`)).join(hi ? " ya " : " or ");
  return hi ? `Kaunsi dish? Likhein ${say}.` : `Which dish do you mean? Say ${say}.`;
}

export const addMoreNotFoundText = (item: string, restaurant: string, hi: boolean) =>
  hi
    ? `${restaurant} mein aapki diet aur allergies ke hisaab se ${item} nahi mila. Cart waisa hi hai.`
    : `I could not find ${item} at ${restaurant} that fits your diet and allergies. Your cart is unchanged.`;

export function otherPlaceText(item: string, restaurant: string, dishes: any[], hi: boolean): string {
  const head = hi
    ? `${restaurant} mein ${item} nahi mila. Doosri jagah se lene ke liye cart replace karna hoga:`
    : `I could not find ${item} at ${restaurant}. To get it from another restaurant, your cart has to be replaced:`;
  const ask = hi ? 'Replace karne ke liye dish ka naam likhein, ya "yes".' : 'Say the dish name, or "yes", to replace your cart.';
  return `${head}\n${dishes.map((d) => `- ${dishLine(d, hi)}`).join("\n")}\n${ask}`;
}

/** A list such as "Allergens: peanut" in a summary reads as if the food contains them. */
export const relabelAllergies = (text: string) =>
  text.replace(/(?:\b(?:avoided|excluded) )?\ballerg(?:ens?|ies|y)(?: (?:avoided|excluded|to avoid))?(?:\*\*)?\s*:/gi, (m) => (m.includes("**") ? "Checked for your allergies**:" : "Checked for your allergies:"));

export function noMatchHereText(restaurant: string, asked: string, others: any[], hi: boolean): string {
  const head = hi ? `${restaurant} mein ${asked} nahi hain.` : `${restaurant} has no ${asked}.`;
  if (others.length === 0) return `${head} ${hi ? "Cart waisa hi hai." : "Your cart is unchanged."}`;
  const from = hi ? "Doosre restaurants se (cart replace karna hoga)" : "From other restaurants (your cart would be replaced)";
  return `${head}\n${from}:\n${others.map((d) => `- ${dishLine(d, hi)}`).join("\n")}`;
}
