import { describe, it, expect } from "vitest";
import { catalog } from "./helpers";

describe("catalog", () => {
  it("loads 120 restaurants and 3000 dishes, 25 per restaurant", () => {
    expect(catalog.restaurants).toHaveLength(120);
    expect(catalog.dishes).toHaveLength(3000);
    for (const r of catalog.restaurants) expect(catalog.dishesOf(r.id)).toHaveLength(25);
  });
  it("keeps ids unchanged and looks them up", () => {
    expect(catalog.restaurant("R001")?.name).toBe("Chaat Hub 1");
    expect(catalog.dish("D0001")?.name).toBe("Mysore Masala Dosa");
    expect(catalog.dish("D9999")).toBeUndefined();
  });
  it("has a centroid for each of the 6 cities and none for an unknown city", () => {
    expect(catalog.cities().sort()).toEqual(["Bengaluru", "Chennai", "Delhi", "Hyderabad", "Mumbai", "Pune"]);
    const c = catalog.centroid("Bengaluru")!;
    expect(c.lat).toBeGreaterThan(12.5);
    expect(c.lat).toBeLessThan(13.5);
    expect(catalog.centroid("Atlantis")).toBeUndefined();
  });
  it("matches the centroid city name case-insensitively", () => {
    expect(catalog.centroid("bengaluru")).toEqual(catalog.centroid("Bengaluru"));
  });
});
