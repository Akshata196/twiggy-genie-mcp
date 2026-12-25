/**
 * Splits a dish name into lower-case whole words. For each word it also adds a simple
 * singular form, so "Prawns" matches "prawn". Matching whole words is what keeps
 * "Eggplant" from implying egg and "Pavlova" from implying pav.
 */
export function nameWords(name: string): Set<string> {
  const words = new Set<string>();
  for (const w of String(name ?? "").toLowerCase().match(/[a-z]+/g) ?? []) {
    words.add(w);
    if (w.endsWith("es")) words.add(w.slice(0, -2));
    if (w.endsWith("s")) words.add(w.slice(0, -1));
  }
  return words;
}
