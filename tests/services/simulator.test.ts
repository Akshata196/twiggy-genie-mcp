import { describe, it, expect } from "vitest";
import { simOffsets, stageAt, stagesReached, nextStatusInSeconds, canCancel, DEFAULT_OFFSETS } from "../../src/services/simulator";

describe("simulator offsets", () => {
  it("defaults are 30 / 120 / 240 / 420 seconds", () => {
    expect(simOffsets({})).toEqual({ accepted: 30, preparing: 120, out_for_delivery: 240, delivered: 420 });
    expect(DEFAULT_OFFSETS.delivered).toBe(420);
  });
  it("reads SIM_* settings from the environment", () => {
    const o = simOffsets({ SIM_ACCEPTED_S: "1", SIM_PREPARING_S: "2", SIM_OUT_FOR_DELIVERY_S: "3", SIM_DELIVERED_S: "4" });
    expect(o).toEqual({ accepted: 1, preparing: 2, out_for_delivery: 3, delivered: 4 });
  });
  it("falls back to the defaults for junk or out-of-order values", () => {
    expect(simOffsets({ SIM_ACCEPTED_S: "abc" })).toEqual(DEFAULT_OFFSETS);
    expect(simOffsets({ SIM_ACCEPTED_S: "500" })).toEqual(DEFAULT_OFFSETS); // not before preparing
    expect(simOffsets({ SIM_ACCEPTED_S: "-5" })).toEqual(DEFAULT_OFFSETS);
  });
});

describe("status from elapsed seconds", () => {
  const o = DEFAULT_OFFSETS;
  it.each([
    [0, "PLACED"], [29.9, "PLACED"], [30, "ACCEPTED"], [119, "ACCEPTED"], [120, "PREPARING"],
    [239, "PREPARING"], [240, "OUT_FOR_DELIVERY"], [419, "OUT_FOR_DELIVERY"], [420, "DELIVERED"], [99999, "DELIVERED"],
  ])("%s s is %s", (s, status) => {
    expect(stageAt(s, o)).toBe(status);
  });
  it("a negative elapsed time (clock skew) is still PLACED", () => {
    expect(stageAt(-5, o)).toBe("PLACED");
  });
  it("lists every stage reached so history can be filled in after a long gap", () => {
    expect(stagesReached(250, o).map((s) => s.status)).toEqual(["PLACED", "ACCEPTED", "PREPARING", "OUT_FOR_DELIVERY"]);
    expect(stagesReached(250, o).map((s) => s.offset_s)).toEqual([0, 30, 120, 240]);
  });
  it("next status countdown", () => {
    expect(nextStatusInSeconds(10, o)).toBe(20);
    expect(nextStatusInSeconds(30, o)).toBe(90);
    expect(nextStatusInSeconds(500, o)).toBeNull();
  });
  it("cancel is allowed only while PLACED or ACCEPTED", () => {
    expect(canCancel(0, o)).toBe(true);
    expect(canCancel(119, o)).toBe(true);
    expect(canCancel(120, o)).toBe(false);
  });
});
