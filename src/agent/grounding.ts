import { canonicalAllergens, DATA_ALLERGENS } from "../core/allergens";
import { getCatalog } from "../core/catalog";

// The model's own words are sent only if every price, ETA, id, dish and restaurant in them came from a
// tool result in this conversation. Tool results are not replayed to the model, so their facts are saved.

export interface Facts {
  names: string[];
  amounts: number[];
  minutes: number[];
  ids: string[];
  safe: string[]; // allergens a search, menu or cart with food in it was filtered for, plus "checked"
}

export const emptyFacts = (): Facts => ({ names: [], amounts: [], minutes: [], ids: [], safe: [] });

const AMOUNT = /(?:₹|\brs\.?|\binr)\s*(\d[\d,]*)|(\d[\d,]*)\s*(?:rupees|rs\b)/gi;
const MINUTES = /(\d+)\s*(?:min|mins|minute|minutes)\b/gi;
const IDS = /\b(ord_[\w-]+|ORD?[-_#]?\d{3,}|D\d{4}|R\d{3})\b|\border\s*(?:id|number|#)\s*(?:is\s*)?[:#]?\s*((?=[\w-]*\d)[\w-]{4,})/gi;
const PLACED = /\border\s+(?:is\s+|has\s+been\s+|was\s+)?(?:confirmed|placed)\b|\b(?:placed|confirmed)\s+(?:your|the)\s+order\b|\border\s+(?:place|confirm)\s+ho\s+gaya/i;
// Only code asks for a yes, under a preview it built itself.
const ASKS_YES = /\b(?:reply|say|type)\s+(?:with\s+)?["'*“]*yes\b|\bshall i (?:place|confirm)\b|\b(?:want|like) me to place\b/i;
// Words that may repeat a number the user said: "nothing under ₹150".
const LIMIT_WORDS = /(?:under|below|within|budget(?:\s+of)?|over|above|less than|up ?to)\s*(?:of\s+)?$/i;
const LABELS = new Set(["total", "subtotal", "eta", "note", "price", "restaurant", "dish", "items", "your order", "delivery", "fees", "veg", "jain", "nonveg", "eggetarian"]);

/** Search hints are written by code and offer dishes: "D0001 Name ₹220 at Restaurant (R001)". */
const HINT_DISH = /(D\d{4}) (.+?) ₹(\d+) at (.+?) \((R\d{3})\)/g;
// A name the user typed may be repeated only to say it is not there.
const UNAVAILABLE = /\b(no|not|none|nothing|cannot|unable|unavailable|without|sorry|nahi)\b|n['’]t\b/i;

const toNumber = (s: string) => Number(s.replace(/,/g, ""));
const plain = (s: string) => s.toLowerCase().replace(/\s+/g, " ").trim();

/** Adds what one tool result showed. Descriptions are restaurant text, so they are never a source. */
export function addFacts(facts: Facts, value: unknown, key = ""): Facts {
  if (Array.isArray(value)) value.forEach((v) => addFacts(facts, v, key));
  else if (value !== null && typeof value === "object") {
    const v = value as Record<string, any>;
    const filtered = v.applied_constraints ?? v.constraints;
    if (filtered && (v.restaurants?.length || v.dishes?.length || v.lines?.length)) facts.safe.push("checked", ...(filtered.allergens ?? []));
    for (const [k, v] of Object.entries(value)) if (k !== "description") addFacts(facts, v, k);
  } else if (typeof value === "number") {
    if (/eta|minutes|seconds/.test(key)) facts.minutes.push(value);
    else if (/price|total|fee|budget|amount|tax/.test(key)) facts.amounts.push(value);
  } else if (typeof value === "string") {
    if (/^(name|cuisine|city)$/.test(key)) facts.names.push(value);
    if (/^(id|order_id|dish_id|restaurant_id)$/.test(key)) facts.ids.push(value);
    if (key === "hints") {
      for (const [, dishId, dish, price, restaurant, restaurantId] of value.matchAll(HINT_DISH)) {
        facts.ids.push(dishId, restaurantId);
        facts.names.push(dish, restaurant);
        facts.amounts.push(Number(price));
      }
    }
    if (key === "message") {
      for (const m of value.matchAll(AMOUNT)) facts.amounts.push(toNumber(m[1] ?? m[2]));
      for (const m of value.matchAll(MINUTES)) facts.minutes.push(Number(m[1]));
    }
  }
  return facts;
}

export function mergeFacts(list: Facts[]): Facts {
  return {
    names: list.flatMap((f) => f.names),
    amounts: list.flatMap((f) => f.amounts),
    minutes: list.flatMap((f) => f.minutes),
    ids: list.flatMap((f) => f.ids),
    safe: list.flatMap((f) => f.safe ?? []), // facts saved before this field have none
  };
}

// "gluten-free", "free of gluten", "contains no gluten", "without nuts".
const ALLERGEN_CLAIM = /\b([a-z]+)[- ]free\b(?! (?:of|from))|\b(?:free (?:of|from)|no|without|not contain(?:ing)?|n't contain)\s+(?:any\s+)?([a-z]+)/g;
const SAFE_CLAIM = /\b(?:is|are|be|it's|they're)\s+(?:\w+\s+){0,2}safe\b|\bsafe (?:for|to eat|option|choice)|\ballergen[- ]free\b/;
// Saying something was not found claims nothing about any food.
const NOT_FOUND = /\b(?:couldn't|could not|cannot|can't|unable|not able|don't have|do not have|nothing)\b|\bno\b[^.]*\b(?:found|available|restaurants?|options?|matches)\b|\bnahi\b/;

/** Claims that food is safe, or free of an allergen, that no filtered tool result backs. */
function safetyClaims(sentence: string, safe: string[]): string[] {
  const s = plain(sentence).replace(/[\u2010-\u2015]/g, "-").replace(/’/g, "'");
  if (s.endsWith("?") || NOT_FOUND.test(s)) return [];
  const bad: string[] = [];
  for (const m of s.matchAll(ALLERGEN_CLAIM)) {
    const tokens = canonicalAllergens([m[1] ?? m[2]]).filter((t) => [...DATA_ALLERGENS, "fish", "sesame"].includes(t));
    if (tokens.some((t) => !safe.includes(t))) bad.push(m[0]);
  }
  const unchecked = s.match(SAFE_CLAIM);
  if (unchecked && !safe.includes("checked")) bad.push(unchecked[0]);
  return bad;
}

let catalogNames: string[] | undefined;
/** Every restaurant, and every dish name of two or more words, so a real but never-searched one is caught. */
function knownCatalogNames(): string[] {
  const c = getCatalog();
  return (catalogNames ??= [...new Set([...c.restaurants.map((r) => plain(r.name)), ...c.dishes.map((d) => plain(d.name.replace(/\s*\(.*\)/, ""))).filter((n) => n.includes(" "))])]);
}

/** Text that is written like a dish or restaurant name: bold, after "from"/"at", or after "2 ×". */
function namesIn(text: string): string[] {
  const found = [
    ...text.matchAll(/\*\*([^*\n]+)\*\*/g),
    ...text.matchAll(/\b(?:from|at)\s+\**([A-Z][\w'&]*(?: +(?:[A-Z&][\w'&]*|\d+))*)/g),
    ...text.matchAll(/\d\s*[×x]\s+\**([A-Z][^:₹(*\n,]+)/g),
  ].flatMap((m) => m[1].split(/[:–—,|(]| - | from | at /));
  return found.map((s) => plain(s.replace(/[.!?]+$/, ""))).filter((s) => /^[a-z]/.test(s) && !LABELS.has(s));
}

/** The claims in `text` that no tool result backs. An empty list means the text may be sent. */
export function ungroundedClaims(text: string, facts: Facts, ctx: { userText: string; ordered: boolean }): string[] {
  const bad: string[] = [];
  const user = plain(ctx.userText);
  const userNumbers = new Set([...user.matchAll(/\d[\d,]*/g)].map((m) => toNumber(m[0])));
  const checkNumbers = (pattern: RegExp, known: number[]) => {
    for (const m of text.matchAll(pattern)) {
      const n = toNumber(m[1] ?? m[2]);
      const repeated = userNumbers.has(n) && LIMIT_WORDS.test(text.slice(0, m.index));
      if (!known.includes(n) && !repeated) bad.push(m[0]);
    }
  };
  checkNumbers(AMOUNT, facts.amounts);
  checkNumbers(MINUTES, facts.minutes);

  for (const m of text.matchAll(IDS)) if (!facts.ids.includes(m[1] ?? m[2])) bad.push(m[0]);

  const names = facts.names.map(plain);
  for (const sentence of text.split(/(?<=[.!?\n])\s+/)) {
    bad.push(...safetyClaims(sentence, facts.safe));
    const denial = UNAVAILABLE.test(sentence);
    const backed = (name: string) => names.some((n) => n.includes(name)) || (denial && user.includes(name));
    const lower = plain(sentence);
    for (const name of knownCatalogNames()) if (lower.includes(name) && !backed(name)) bad.push(name);
    for (const name of namesIn(sentence)) if (!backed(name)) bad.push(name);
  }

  if (!ctx.ordered && PLACED.test(text)) bad.push("says an order was placed");
  if (ASKS_YES.test(text)) bad.push("asks for a yes without a preview");
  return bad;
}
