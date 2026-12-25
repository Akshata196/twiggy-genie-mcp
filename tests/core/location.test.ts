import { describe, it, expect } from "vitest";
import { resolveLocation } from "../../src/core/location";
import { catalog } from "./helpers";

describe("resolveLocation", () => {
  it("uses the profile address when it has coordinates", () => {
    expect(resolveLocation({ city: "Pune", address: { lat: 18.5, lng: 73.8 } }, catalog)).toEqual({ lat: 18.5, lng: 73.8, source: "profile_address" });
  });
  it("falls back to the city centroid", () => {
    const loc = resolveLocation({ city: "pune" }, catalog);
    expect(loc?.source).toBe("city_centroid");
    expect(loc?.lat).toBeCloseTo(catalog.centroid("Pune")!.lat);
  });
  it("ignores an address with bad numbers", () => {
    expect(resolveLocation({ city: "Pune", address: { lat: NaN, lng: 1 } }, catalog)?.source).toBe("city_centroid");
  });
  it("is null for an unknown city and no address", () => {
    expect(resolveLocation({ city: "Atlantis" }, catalog)).toBeNull();
    expect(resolveLocation({}, catalog)).toBeNull();
  });
});
