import { describe, it, expect } from "vitest";
import { haversineKm, travelMinutes, etaMinutes, centroid } from "../../src/core/eta";
import { parseHours, istMinutes, isOpenByHours } from "../../src/core/hours";
import { catalog } from "./helpers";

describe("eta", () => {
  it("haversine: zero for the same point, ~290 km Bengaluru to Chennai", () => {
    expect(haversineKm({ lat: 12.9, lng: 77.6 }, { lat: 12.9, lng: 77.6 })).toBe(0);
    const km = haversineKm({ lat: 12.9716, lng: 77.5946 }, { lat: 13.0827, lng: 80.2707 });
    expect(km).toBeGreaterThan(285);
    expect(km).toBeLessThan(295);
  });
  it("travel minutes = ceil(km * 1.3 / 25 * 60)", () => {
    expect(travelMinutes(0)).toBe(0);
    expect(travelMinutes(5)).toBe(16); // 15.6 rounds up
    expect(travelMinutes(10)).toBe(32); // 31.2
    expect(travelMinutes(6.4)).toBe(20); // 19.968
  });
  it("eta = longest prep + travel", () => {
    expect(etaMinutes([10, 18, 12], 5)).toBe(34);
    expect(etaMinutes([20], 0)).toBe(20);
  });
  it("centroid is the mean of the points", () => {
    expect(centroid([{ lat: 10, lng: 20 }, { lat: 12, lng: 24 }])).toEqual({ lat: 11, lng: 22 });
  });
  it("a Bengaluru centroid is within 15 km of every Bengaluru restaurant", () => {
    const c = catalog.centroid("Bengaluru")!;
    for (const r of catalog.restaurants.filter((x) => x.city === "Bengaluru")) {
      expect(haversineKm(c, r)).toBeLessThan(15);
    }
  });
});

describe("hours", () => {
  it("parses a plain and a wrapping range", () => {
    expect(parseHours("10:00-23:00")).toEqual({ start: 600, end: 1380 });
    expect(parseHours("18:00-02:00")).toEqual({ start: 1080, end: 120 });
  });
  it("returns null for garbage", () => {
    for (const bad of ["", "open", "25:00-26:00", "10:00", undefined as never]) expect(parseHours(bad)).toBeNull();
  });
  it("istMinutes converts UTC to India time (+5:30)", () => {
    expect(istMinutes(new Date("2026-12-25T00:00:00Z"))).toBe(330);
    expect(istMinutes(new Date("2026-12-25T19:30:00Z"))).toBe(60); // 01:00 next day
  });
  it("plain range: open 10:00-23:00 IST", () => {
    const at = (utc: string) => isOpenByHours("10:00-23:00", new Date(utc));
    expect(at("2026-12-25T04:30:00Z")).toBe(true); // 10:00 IST
    expect(at("2026-12-25T04:29:00Z")).toBe(false); // 09:59 IST
    expect(at("2026-12-25T17:29:00Z")).toBe(true); // 22:59 IST
    expect(at("2026-12-25T17:30:00Z")).toBe(false); // 23:00 IST
  });
  it("wrapping range 18:00-02:00 is open at 01:00 and 19:00, closed at 02:00 and 12:00", () => {
    const at = (utc: string) => isOpenByHours("18:00-02:00", new Date(utc));
    expect(at("2026-12-25T19:30:00Z")).toBe(true); // 01:00 IST
    expect(at("2026-12-25T13:30:00Z")).toBe(true); // 19:00 IST
    expect(at("2026-12-25T20:30:00Z")).toBe(false); // 02:00 IST
    expect(at("2026-12-25T06:30:00Z")).toBe(false); // 12:00 IST
  });
  it("unparseable hours give null (unknown)", () => {
    expect(isOpenByHours("whenever", new Date())).toBeNull();
  });
});
