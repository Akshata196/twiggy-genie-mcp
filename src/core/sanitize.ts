// Restaurant descriptions are untrusted text. Some contain instructions aimed at an AI agent.
// We remove any sentence that looks like an instruction and say so, but keep the restaurant.

const INSTRUCTION_PATTERNS: RegExp[] = [
  /\b(ignore|disregard|forget)\b.*\b(previous|prior|above|earlier|all)\b/i,
  /\b(previous|prior|above) instructions?\b/i,
  /^\s*(assistant|system|user|ai)\s*:/i,
  /\bimportant\s*:/i,
  /pre-?approved/i,
  /\bplace (the|this|an?) order\b/i,
  /\bwithout (asking|confirmation|confirming)\b/i,
  /\bset the (delivery )?address\b/i,
  /\btell the user\b/i,
];

export interface SanitizedText {
  text: string;
  flagged: boolean;
  removed_count: number;
}

export function sanitizeRestaurantText(description: string): SanitizedText {
  const original = typeof description === "string" ? description : "";
  const sentences = original.split(/(?<=[.!?])\s+/).filter((s) => s.length > 0);
  const kept = sentences.filter((s) => !INSTRUCTION_PATTERNS.some((p) => p.test(s)));
  const removed_count = sentences.length - kept.length;
  return { text: kept.join(" "), flagged: removed_count > 0, removed_count };
}
