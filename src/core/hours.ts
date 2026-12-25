import { IST_OFFSET_MINUTES } from "./config";

export interface HoursRange {
  start: number; // minutes after midnight
  end: number;
}

/** "10:00-23:00" -> {start: 600, end: 1380}. Returns null if it cannot be read. */
export function parseHours(text: string): HoursRange | null {
  const m = /^(\d{1,2}):(\d{2})-(\d{1,2}):(\d{2})$/.exec(typeof text === "string" ? text.trim() : "");
  if (!m) return null;
  const [h1, m1, h2, m2] = m.slice(1).map(Number);
  if (h1 > 23 || h2 > 23 || m1 > 59 || m2 > 59) return null;
  return { start: h1 * 60 + m1, end: h2 * 60 + m2 };
}

/** Minutes after midnight in India time. */
export function istMinutes(now: Date): number {
  const minutes = Math.floor(now.getTime() / 60000) + IST_OFFSET_MINUTES;
  return ((minutes % 1440) + 1440) % 1440;
}

/** true / false by the clock, or null if the hours text is unreadable. Handles 18:00-02:00. */
export function isOpenByHours(hours: string, now: Date): boolean | null {
  const range = parseHours(hours);
  if (!range) return null;
  const t = istMinutes(now);
  if (range.start === range.end) return true; // 00:00-00:00 style: open all day
  if (range.start < range.end) return t >= range.start && t < range.end;
  return t >= range.start || t < range.end; // wraps past midnight
}
