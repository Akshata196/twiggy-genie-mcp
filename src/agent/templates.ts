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
