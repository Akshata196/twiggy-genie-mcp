import { describe, it, expect } from "vitest";
import { EMPTY_GATE, applyToolResult, markShown, placeArgs } from "../../src/agent/gate";

const preview = (id = "cf_a") => applyToolResult(EMPTY_GATE, "preview_order", true, { confirmation_id: id, summary: { total: 300 } });
const needSecond = applyToolResult(EMPTY_GATE, "place_order", false, {
  error: { code: "SECOND_CONFIRMATION_REQUIRED", details: { confirmation_id: "cf_a", total: 2500 } },
});

describe("confirmation gate", () => {
  it("stays locked with nothing pending", () => expect(placeArgs(EMPTY_GATE, "yes")).toBeNull());
  it("stays locked until the preview was shown", () => expect(placeArgs(preview(), "yes")).toBeNull());
  it("unlocks a shown preview on a clear yes, with the stored id only", () => {
    expect(placeArgs(markShown(preview()), "yes")).toEqual({ confirmation_id: "cf_a" });
  });
  it("stays locked on anything but a clear yes", () => expect(placeArgs(markShown(preview()), "yes but make it two")).toBeNull());
  it("is cleared by a cart change and replaced by a new preview", () => {
    const shown = markShown(preview());
    expect(applyToolResult(shown, "add_to_cart", true, {})).toEqual(EMPTY_GATE);
    const next = applyToolResult(shown, "preview_order", true, { confirmation_id: "cf_b", summary: { total: 1 } });
    expect(next.confirmationId).toBe("cf_b");
    expect(placeArgs(next, "yes")).toBeNull();
  });
  it("keeps the preview when a cart change or a read fails", () => {
    const shown = markShown(preview());
    expect(applyToolResult(shown, "add_to_cart", false, {})).toEqual(shown);
    expect(applyToolResult(shown, "view_cart", true, {})).toEqual(shown);
  });
  it("asks for the second yes and then adds confirm_total", () => {
    expect(placeArgs(needSecond, "yes")).toBeNull(); // the exact total has not been shown yet
    expect(placeArgs(markShown(needSecond), "haan kar do")).toEqual({ confirmation_id: "cf_a", confirm_total: 2500 });
  });
  it("is cleared after placing, or after a stale id", () => {
    const shown = markShown(preview());
    expect(applyToolResult(shown, "place_order", true, {})).toEqual(EMPTY_GATE);
    expect(applyToolResult(shown, "place_order", false, { error: { code: "CONFIRMATION_EXPIRED", details: {} } })).toEqual(EMPTY_GATE);
  });
});
