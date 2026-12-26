// PLAN 2.6: the WHOLE message must be one of these. Anything extra means no.
const YES = new Set([
  // English
  "yes", "y", "yep", "yeah", "ok", "okay", "sure", "confirm", "go ahead", "yes go ahead", "place it", "yes place it",
  "place the order", "yes place the order", "order it", "do it", "yes confirm",
  // Hinglish
  "haan", "han", "ha", "haan kar do", "kar do", "theek hai", "thik hai", "done", "order kar do", "confirm kar do",
]);
const FILLER = new Set(["please", "pls", "plz", "ji"]);

export function isClearYes(message: string): boolean {
  if (message.includes("?")) return false;
  const words = message.toLowerCase().replace(/[.,!]/g, " ").split(/\s+/).filter((w) => w && !FILLER.has(w));
  return YES.has(words.join(" "));
}
