import { describe, it, expect } from "vitest";
import { isClearYes } from "../../src/agent/yes";

describe("isClearYes", () => {
  const yes = [
    "yes", "Yes!", "  YES  ", "y", "yep", "yeah", "ok", "Okay.", "sure", "confirm", "go ahead", "place it",
    "place the order", "order it", "do it", "yes please", "please place the order",
    "haan", "han", "ha", "Haan ji", "haan kar do", "kar do", "theek hai", "thik hai", "done", "order kar do", "confirm kar do",
  ];
  const no = [
    "", "   ", "no", "maybe", "nahi", "yes?", "ok?", "yes, but make it two", "yes and add a drink", "what's the ETA?",
    "haan lekin do kar do", "haan par ek aur", "kitna time lagega?", "kar do 2", "yes remove the naan", "change it",
    "don't place it", "ok what is the total", "yesterday", "theek hai but swap it", "please",
  ];
  it.each(yes)("accepts %j", (m) => expect(isClearYes(m)).toBe(true));
  it.each(no)("rejects %j", (m) => expect(isClearYes(m)).toBe(false));
});
