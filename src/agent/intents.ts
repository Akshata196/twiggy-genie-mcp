import type { Offered } from "./dishes";
import { isClearYes } from "./yes";

// What a message asks for, when code (not the model) has to act on it. English and Hinglish.

const words = (s: string) => s.toLowerCase().replace(/\(.*?\)/g, " ").replace(/['’]/g, "").replace(/[^a-z0-9]+/g, " ").trim();

const PAST = /\b(past|previous|recent|old|all|earlier|purane|pichle)( \w+)? orders\b|\border history\b|^(show |give |list )?(me )?my orders$|\blast \d+ orders\b/;
const LATEST = /\bwhere(s| is| are)? (my|the)( \w+)? order\b|\b(latest|last|current|recent|active) orders?\b|\border status\b|\bstatus of (my|the)( \w+)? order\b|\btrack (my |the )?(\w+ )?order\b|\border (kaha|kahan|kidhar)\b|\b(kaha|kahan|kidhar) (hai )?(mera )?order\b/;
/** Messages that act on an order or the cart are not questions. */
const ACTION = /\b(cancel|repeat|again|reorder|same|add|remove)\b/;

export function orderQuestion(message: string): "latest" | "past" | null {
  const m = words(message);
  if (ACTION.test(m)) return null;
  if (PAST.test(m)) return "past";
  return LATEST.test(m) ? "latest" : null;
}

export const isPlaceOrder = (message: string) =>
  /^(please )?(checkout|(place|confirm)( my| the)? order|order (place|confirm)( kar ?(do|o))?)( please| now)?$/.test(words(message));

export const isShowRequest = (message: string) => /\b(show|options?|suggest|recommend|dikhao|dikha do)\b/.test(words(message)) && !/\b(add|cart)\b/.test(words(message));

export const asksCartChange = (message: string) =>
  /\b(add|order|remove|delete|clear|change|make (it|that|them)|instead|swap|replace|want|get me|ill (take|have)|mangao|mangwao|chahiye|hata)\b/.test(words(message));

// Words that carry no choice of dish.
const FILLER = new Set("yes y yep yeah ok okay sure add it that this one the a an please pls ji haan han ha kar karo do de dijiye wala wali chahiye i ill want will take have get me order to my cart go ahead and replace".split(" "));
const AGREES = /\b(add|replace|yes|yep|yeah|ok|okay|sure|haan|han|ha)\b/;

/** The user's answer to dishes Genie offered: one to add, several to ask about, or null (not an answer). */
export function pickFromOffer(message: string, offer: Offered[]): Offered[] | null {
  if (offer.length === 0 || message.includes("?")) return null;
  const all = words(message).split(" ");
  const named = all.filter((w) => !FILLER.has(w));
  if (named.length === 0) return isClearYes(message) || AGREES.test(words(message)) ? offer : null;
  const matches = offer.filter((d) => {
    const known = words(`${d.name} ${d.restaurant}`).split(" ");
    // At least one word must be from the dish itself, not only the restaurant.
    return named.every((w) => known.includes(w) || w === "from") && named.some((w) => words(d.name).split(" ").includes(w));
  });
  return matches.length ? matches : null;
}

export interface CartEdit {
  action: "add" | "remove" | "set";
  item: string; // "" means "it"
  qty: number;
}

const NUMBERS: Record<string, number> = { a: 1, an: 1, one: 1, ek: 1, two: 2, do: 2, three: 3, teen: 3, four: 4, char: 4, five: 5, paanch: 5 };
const NUM = "(\\d+|a|an|one|ek|two|do|three|teen|four|char|five|paanch)";
const qtyFrom = (w: string | undefined) => (w === undefined ? 1 : NUMBERS[w] ?? Number(w));
// Not a dish name: the message needs the model.
const NOT_A_DISH = /\b(it|that|this|more|items?|something|anything|first|second|third|last|same|no|not|without|under|from|and|or|cart|order|dikhao|option|options)\b/;

const itemWords = (s: string) => words(s).split(" ").map((w) => w.replace(/(?<=..)s$/, ""));
/** Every word of `item` is in the name. Plurals count. */
export const matchesItem = (name: string, item: string) => itemWords(item).every((w) => itemWords(name).includes(w));

export function cartEdit(message: string): CartEdit | null {
  if (message.includes("?")) return null;
  const m = words(message).replace(/^(please|pls) | (please|pls)$/g, "");
  const item = (s: string) => s.replace(/^(the|a|an) /, "");
  const edit = (action: CartEdit["action"], name: string, qty: number): CartEdit | null => (NOT_A_DISH.test(name) || !name || name in NUMBERS ? null : { action, item: name, qty });
  let hit: RegExpMatchArray | null;

  if ((hit = m.match(/^(?:remove|delete) (.+?)(?: from (?:my |the )?cart)?$/) ?? m.match(/^(.+?) (?:hata|hatao|hata do|remove karo|remove kar do|nikal do)$/))) {
    const name = item(hit[1]);
    return /^(it|that|this)$/.test(name) ? { action: "remove", item: "", qty: 0 } : edit("remove", name, 0);
  }
  if ((hit = m.match(new RegExp(`^make (?:it|that) ${NUM}$`)))) return { action: "set", item: "", qty: qtyFrom(hit[1]) };
  if ((hit = m.match(new RegExp(`^make (?:the )?(.+?) ${NUM}$`)))) return edit("set", hit[1], qtyFrom(hit[2]));
  // "add a gulab jamun too", "add one more naan"
  if ((hit = m.match(new RegExp(`^(?:also |and )?add (?:${NUM} )?(?:more )?(.+?)(?: too| also| as well| bhi)?(?: to (?:my |the )?cart)?$`)))) return edit("add", item(hit[2]), qtyFrom(hit[1]));
  // "aur ek naan", "ek aur naan", "naan bhi add karo"
  const rest = m.replace(/ (add )?(karo|kar do|chahiye|dena|de do)$/, "");
  if ((hit = rest.match(new RegExp(`^(?:aur ${NUM}|${NUM} aur|aur) (.+?)(?: bhi)?$`)))) return edit("add", hit[3], qtyFrom(hit[1] ?? hit[2]));
  if ((hit = rest.match(new RegExp(`^(?:${NUM} )?(.+?) bhi$`)))) return edit("add", hit[2], qtyFrom(hit[1]));
  return null;
}

export interface Filters {
  min_spice?: number;
  max_price?: number;
  diet?: "veg";
}

/** The dish filters the message states. They are forced on every search in the turn. */
export function requestedFilters(message: string): Filters {
  const m = words(message);
  const price = m.match(/\b(?:under|below|within) (?:rs )?(\d+)/) ?? m.match(/\b(\d+) (?:ke andar|se kam|tak)\b/);
  return {
    ...(/\b(spicy|teekha|teekhi|tikha)\b/.test(m) && !/\b(not|less|no|kam|non) (too |very )?(spicy|teekha|tikha)\b/.test(m) ? { min_spice: 3 } : {}),
    ...(price ? { max_price: Number(price[1]) } : {}),
    ...(/(?<!non )\b(veg|vegetarian)\b/.test(m) ? { diet: "veg" as const } : {}),
  };
}

const ASKS_FOOD = /\b(give|show|want|get|suggest|dikhao|chahiye)\b/;
const NOT_DISH_WORDS = new Set("give show me us some something also too aur kuch bhi dikhao do chahiye want get suggest i please pls dish dishes food option options more any a an the spicy teekha teekhi tikha veg vegetarian under below within rs ke andar se kam tak".split(" "));

/** "give some spicy also": more food to choose from, keeping the cart. Returns the dish words asked for. */
export function moreFood(message: string): { item: string } | null {
  const m = words(message);
  if (!/\b(also|too|aur)\b/.test(m) || /\b(add|remove|delete|order|cart|cancel|track|make|it|that|this)\b/.test(m)) return null;
  const item = m.split(" ").filter((w) => !NOT_DISH_WORDS.has(w) && !/^\d+$/.test(w)).join(" ");
  return Object.keys(requestedFilters(message)).length || (ASKS_FOOD.test(m) && item) ? { item } : null;
}

/** The candidates the reply actually names: those are the offer. */
export function offeredIn(reply: string, candidates: Offered[]): Offered[] {
  const text = words(reply);
  const mentioned = candidates.filter((d) => ` ${text} `.includes(` ${words(d.name)} `));
  // "Paneer Tikka" inside "Paneer Tikka Masala" is not a second offer.
  const named = mentioned.filter((d) => !mentioned.some((o) => words(o.name) !== words(d.name) && ` ${words(o.name)} `.includes(` ${words(d.name)} `)));
  // The same dish name at several places: keep the restaurant the reply names, else the first.
  const byName = new Map<string, Offered>();
  for (const d of named) {
    const key = words(d.name);
    if (!byName.has(key) || (text.includes(words(d.restaurant)) && !text.includes(words(byName.get(key)!.restaurant)))) byName.set(key, d);
  }
  return [...byName.values()].slice(0, 3);
}
