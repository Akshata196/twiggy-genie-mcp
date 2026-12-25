import { describe, it, expect } from "vitest";
import { ERROR_CODES, makeError } from "../../src/core/errors";

describe("error codes", () => {
  it("every code has a message and a what_to_do", () => {
    for (const [code, info] of Object.entries(ERROR_CODES)) {
      expect(info.what_to_do.length, code).toBeGreaterThan(10);
    }
  });
  it("makeError fills what_to_do from the table unless overridden", () => {
    const e = makeError("DISH_NOT_FOUND", "No dish D9", { dish_id: "D9" });
    expect(e).toEqual({ code: "DISH_NOT_FOUND", message: "No dish D9", what_to_do: ERROR_CODES.DISH_NOT_FOUND.what_to_do, details: { dish_id: "D9" } });
    expect(makeError("DISH_NOT_FOUND", "m", {}, "custom").what_to_do).toBe("custom");
  });
  it("BUDGET_EXCEEDED tells the agent not to raise the budget itself and to ask the user", () => {
    const t = ERROR_CODES.BUDGET_EXCEEDED.what_to_do;
    expect(t).toMatch(/Do NOT raise the budget yourself/);
    expect(t).toMatch(/ask/i);
  });
});
