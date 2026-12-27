// "I added it" must be true. Each claim of an action needs a successful tool call in the same turn.

export interface Done {
  cart: boolean; // add_to_cart succeeded
  placed: boolean; // an order tool succeeded
  cancelled: boolean;
  orders: boolean; // an order tool answered, even with "no such order"
}

const claim = (verbs: string) =>
  new RegExp(`\\b(?:i(?:'ve| have)?(?: just| now)? (?:${verbs})|(?:has|have) been (?:${verbs})|(?:is|was|are) (?:now )?(?:${verbs}))\\b|^\\W*(?:done\\W+)?(?:${verbs})\\b|\\b(?:${verbs})\\b.{0,60}\\b(?:to|from|in) (?:your|the) (?:cart|order)\\b`, "i");
const CART = claim("added|removed|updated");
const CART_HINGLISH = /\b(add|remove|update) (kar diya|kar di|ho gaya)\b|\bhata diya\b/i;
const PLACED = claim("placed");
const CANCELLED = claim("cancell?ed");
const CANCELLED_HINGLISH = /\bcancel (kar diya|ho gaya)\b/i;
const ABOUT_ORDERS =
  /\b(no|zero)( \w+)? orders?\b|\b(don't|do not|doesn't) have (any |an? )?(\w+ )?orders?\b|\b(haven't|have not|never) (placed|ordered)\b|\byou(?:'ve| have) \w+( \w+)? orders?\b|\bkoi( \w+)? order(s)? nahi\b/i;
const NEGATED = /\b(not|nothing|never|no changes|couldn't|could not|cannot|can't|unable|nahi)\b|n't\b/i;

/** The action or order claims in `text` that this turn's tool calls do not back. */
export function actionClaims(text: string, done: Done): string[] {
  const bad: string[] = [];
  for (const sentence of text.replace(/’/g, "'").split(/(?<=[.!?\n])\s+/)) {
    if (sentence.trim().endsWith("?")) continue;
    if (!done.orders && ABOUT_ORDERS.test(sentence)) bad.push("says which orders exist");
    if (NEGATED.test(sentence)) continue;
    if (!done.cart && (CART.test(sentence) || CART_HINGLISH.test(sentence))) bad.push("says the cart changed");
    if (!done.placed && PLACED.test(sentence)) bad.push("says an order was placed");
    if (!done.cancelled && (CANCELLED.test(sentence) || CANCELLED_HINGLISH.test(sentence))) bad.push("says an order was cancelled");
  }
  return bad;
}

/** Raw tool output or an error envelope, which must never reach the user. */
export const looksRaw = (text: string) => /^\s*(```(json)?\s*)?[[{]/.test(text) || /"(ok|error|code|what_to_do)"\s*:/.test(text);
