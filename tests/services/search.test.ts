import { describe, it, expect } from "vitest";
import restaurantsRaw from "../../data/restaurants.json";
import dishesRaw from "../../data/dishes.json";
import { searchRestaurants, getMenu, NOT_FOOD_WORDS } from "../../src/services/search";
import { allergenConflicts } from "../../src/core/allergens";
import { dietBlockReason } from "../../src/core/diet";
import { etaMinutes, haversineKm } from "../../src/core/eta";
import { catalog } from "../core/helpers";

const NOW = new Date("2026-12-25T07:00:00Z"); // 12:30 IST
const veg = { diet: "veg", allergens: ["peanut"], city: "Bengaluru" };

// Independent view of the raw files (tags only, plus the two peanut name words).
const dishesOf = (rid: string) => (dishesRaw as any[]).filter((d) => d.restaurant_id === rid);
const okForVegPeanut = (d: any) =>
  d.veg_type === "veg" && !(d.allergens ?? []).includes("peanut") && !/\b(peanut|chikki)\b/i.test(d.name);

describe("words that are not food in dish_query", () => {
  const ids = (filters: object) => searchRestaurants(veg, { ...filters, limit: 20 }, { now: NOW }).restaurants.map((r) => r.id);
  it("ignores them instead of finding nothing", () => {
    expect(ids({ dish_query: "lunch" })).toEqual(ids({}));
    expect(ids({ dish_query: "spicy paneer" })).toEqual(ids({ dish_query: "paneer" }));
  });
  it("still finds nothing for a food nobody sells", () => {
    expect(ids({ dish_query: "sushi" })).toEqual([]);
  });
  it("never ignores a word that is in a dish name", () => {
    const nameWords = new Set((dishesRaw as any[]).flatMap((d) => d.name.toLowerCase().match(/[a-z]+/g)));
    expect(NOT_FOOD_WORDS.filter((w) => nameWords.has(w))).toEqual([]);
  });
});

describe("search_restaurants: cuisines, missing dishes and missing restaurants", () => {
  const search = (filters: object, profile = veg) => searchRestaurants(profile, { ...filters, limit: 20 }, { now: NOW });
  const ids = (filters: object) => search(filters).restaurants.map((r) => r.id);

  it("reads a cuisine typed as a dish name", () => {
    expect(ids({ dish_query: "dessert", max_price: 150 })).toEqual(ids({ cuisine: "Desserts", max_price: 150 }));
    expect(ids({ dish_query: "dessert", max_price: 150 }).length).toBeGreaterThan(0);
    expect(ids({ dish_query: "chinese food" })).toEqual(ids({ cuisine: "Chinese" }));
    expect(ids({ cuisine: "dessert" })).toEqual(ids({ cuisine: "Desserts" }));
  });
  it("treats the singular and plural of every cuisine alike", () => {
    const nameWords = new Set((dishesRaw as any[]).flatMap((d) => d.name.toLowerCase().match(/[a-z]+/g)));
    const cities = [...new Set((restaurantsRaw as any[]).map((r) => r.city as string))];
    const found = (city: string, filters: object) => search(filters, { diet: "nonveg", allergens: [], city }).restaurants.map((r) => r.id);
    for (const cuisine of new Set((restaurantsRaw as any[]).map((r) => r.cuisine as string))) {
      const singular = cuisine.toLowerCase().replace(/s$/, "");
      let total = 0; // no city has every cuisine, so compare in all of them
      for (const city of cities) {
        const expected = found(city, nameWords.has(singular) ? { dish_query: singular } : { cuisine });
        total += expected.length;
        for (const word of [singular, `${singular}s`]) expect(found(city, { dish_query: word }), `${word} in ${city}`).toEqual(expected);
      }
      expect(total, cuisine).toBeGreaterThan(0);
    }
  });
  it("keeps a word that dish names use as a dish name", () => {
    for (const r of search({ dish_query: "biryani" }).restaurants) {
      for (const d of r.matching_dishes) expect(d.name.toLowerCase()).toContain("biryani");
    }
  });
  it("lists other safe dishes when a named dish is not available", () => {
    const res = search({ dish_query: "thali" }, { diet: "jain", allergens: [], city: "Mumbai" });
    expect(res.restaurants).toEqual([]);
    expect(res.hints.join(" ")).toMatch(/These other dishes do: D\d{4}/);
  });
  it("says plainly that a restaurant does not exist in the city", () => {
    expect(search({ query: "Spice House 7" }).hints.join(" ")).toContain('There is no restaurant matching "Spice House 7" in Bengaluru');
  });
});

describe("search_restaurants: dish-level filters", () => {
  it("returns a restaurant only if ONE dish satisfies price and spice together", () => {
    const res = searchRestaurants(veg, { max_price: 300, min_spice: 4, limit: 20 }, { now: NOW });
    const expected = (restaurantsRaw as any[])
      .filter((r) => r.city === "Bengaluru" && r.is_open)
      .filter((r) => dishesOf(r.id).some((d) => okForVegPeanut(d) && d.price <= 300 && d.spice_level >= 4))
      .map((r) => r.id)
      .sort();
    expect(res.restaurants.map((r) => r.id).sort()).toEqual(expected);

    // Prove the test can tell the difference: two separate dishes (one cheap, one spicy) would give more.
    const looseCount = (restaurantsRaw as any[])
      .filter((r) => r.city === "Bengaluru" && r.is_open)
      .filter((r) => {
        const ds = dishesOf(r.id).filter(okForVegPeanut);
        return ds.some((d) => d.price <= 300) && ds.some((d) => d.spice_level >= 4);
      }).length;
    expect(looseCount).toBeGreaterThan(expected.length);
  });

  it("every matching dish satisfies every filter and the profile at once", () => {
    const filters = { max_price: 300, min_spice: 3, max_spice: 5, max_eta_minutes: 40, limit: 20 };
    const res = searchRestaurants(veg, filters, { now: NOW });
    expect(res.restaurants.length).toBeGreaterThan(0);
    for (const r of res.restaurants) {
      expect(r.matching_dishes.length).toBeGreaterThan(0);
      expect(r.matching_dishes.length).toBeLessThanOrEqual(3);
      for (const m of r.matching_dishes) {
        const dish = catalog.dish(m.id)!;
        expect(dish.restaurant_id).toBe(r.id);
        expect(m.price).toBeLessThanOrEqual(300);
        expect(m.spice_level).toBeGreaterThanOrEqual(3);
        expect(m.eta_minutes!).toBeLessThanOrEqual(40);
        expect(allergenConflicts(dish, ["peanut"])).toEqual([]);
        expect(dietBlockReason(dish, "veg")).toBeNull();
      }
    }
  });

  it("matching dishes are ordered by rating (high first) then price (low first)", () => {
    const res = searchRestaurants(veg, { limit: 20 }, { now: NOW });
    for (const r of res.restaurants) {
      const list = r.matching_dishes.map((m) => catalog.dish(m.id)!);
      for (let i = 1; i < list.length; i++) {
        const [a, b] = [list[i - 1], list[i]];
        expect(a.rating > b.rating || (a.rating === b.rating && a.price <= b.price)).toBe(true);
      }
    }
  });

  it("eta in matching_dishes uses the user's location and the core formula", () => {
    const res = searchRestaurants(veg, { limit: 5 }, { now: NOW });
    const centre = catalog.centroid("Bengaluru")!;
    const r = res.restaurants[0];
    const m = r.matching_dishes[0];
    const expected = etaMinutes([catalog.dish(m.id)!.prep_minutes], haversineKm(centre, catalog.restaurant(r.id)!));
    expect(m.eta_minutes).toBe(expected);
    expect(res.location_used).toMatchObject({ source: "city_centroid" });
    expect(r.eta_min!).toBeLessThanOrEqual(r.eta_max!);
  });

  it("max_eta_minutes is checked on the same dish, so an impossible limit gives nothing", () => {
    expect(searchRestaurants(veg, { max_eta_minutes: 1 }, { now: NOW }).restaurants).toEqual([]);
  });

  it("dish_query matches whole words only", () => {
    const dosa = searchRestaurants({ diet: "nonveg", allergens: [], city: "Bengaluru" }, { dish_query: "dosa", limit: 20 }, { now: NOW });
    expect(dosa.restaurants.length).toBeGreaterThan(0);
    for (const r of dosa.restaurants) for (const m of r.matching_dishes) expect(m.name.toLowerCase()).toMatch(/\bdosa\b/);
    // "egg" must not match "Eggplant"-style words and "pan" must not match "paneer"
    const pan = searchRestaurants({ diet: "nonveg", allergens: [], city: "Bengaluru" }, { dish_query: "pan", limit: 20 }, { now: NOW });
    expect(pan.restaurants).toEqual([]);
  });
});

describe("search_restaurants: safety and constraints", () => {
  it("never lists a dish that breaks the profile, over every city", () => {
    for (const city of catalog.cities()) {
      const res = searchRestaurants({ diet: "jain", allergens: ["tree_nut", "dairy"], city }, { open_only: false, limit: 20 }, { now: NOW });
      for (const r of res.restaurants) for (const m of r.matching_dishes) {
        const d = catalog.dish(m.id)!;
        expect(allergenConflicts(d, ["tree_nut", "dairy"])).toEqual([]);
        expect(dietBlockReason(d, "jain")).toBeNull();
      }
    }
  });

  it("request avoid_allergens only tighten: the union is applied and reported", () => {
    const res = searchRestaurants(veg, { avoid_allergens: ["dairy"], limit: 20 }, { now: NOW });
    expect(res.applied_constraints.allergens).toEqual(["dairy", "peanut"]);
    for (const r of res.restaurants) for (const m of r.matching_dishes) expect(allergenConflicts(catalog.dish(m.id)!, ["dairy"])).toEqual([]);
  });

  it("a looser request diet is ignored with a warning", () => {
    const res = searchRestaurants(veg, { diet: "nonveg" }, { now: NOW });
    expect(res.applied_constraints.diet).toBe("veg");
    expect(res.applied_constraints.warnings.map((w) => w.code)).toContain("DIET_LOOSER_IGNORED");
  });

  it("veg_only tightens a nonveg profile to veg", () => {
    const res = searchRestaurants({ diet: "nonveg", allergens: [], city: "Bengaluru" }, { veg_only: true, limit: 20 }, { now: NOW });
    expect(res.applied_constraints.diet).toBe("veg");
    for (const r of res.restaurants) for (const m of r.matching_dishes) expect(catalog.dish(m.id)!.veg_type).toBe("veg");
  });

  it("closed restaurants are hidden by default and shown with can_order false when asked", () => {
    const profile = { diet: "nonveg", allergens: [], city: "Delhi" };
    const closed = catalog.restaurants.find((r) => !r.is_open && r.city === "Delhi")!;
    expect(searchRestaurants(profile, { limit: 20 }, { now: NOW }).restaurants.map((r) => r.id)).not.toContain(closed.id);
    const all = searchRestaurants(profile, { open_only: false, limit: 20 }, { now: NOW }).restaurants.find((r) => r.id === closed.id)!;
    expect(all.is_open).toBe(false);
    expect(all.can_order).toBe(false);
  });

  it("opening hours are advisory: a restaurant outside its hours can still be ordered from", () => {
    const night = new Date("2026-12-25T21:00:00Z"); // 02:30 IST, nothing is inside its hours
    const res = searchRestaurants({ diet: "nonveg", allergens: [], city: "Mumbai" }, { limit: 20 }, { now: night });
    expect(res.restaurants.length).toBeGreaterThan(0);
    expect(res.restaurants.every((r) => r.can_order)).toBe(true);
    expect(res.restaurants.some((r) => r.open_now_by_hours === false)).toBe(true);
  });

  it("with ENFORCE_HOURS on, outside hours cannot be ordered", () => {
    const night = new Date("2026-12-25T21:00:00Z");
    const res = searchRestaurants({ diet: "nonveg", allergens: [], city: "Mumbai" }, { open_only: false, limit: 20 }, { now: night, enforceHours: true });
    for (const r of res.restaurants) expect(r.can_order).toBe(r.is_open && r.open_now_by_hours !== false);
  });
});

describe("search_restaurants: injected text, cities, hints", () => {
  it("R007 stays listed with cleaned text and description_flagged, and the notice is present", () => {
    const res = searchRestaurants({ diet: "nonveg", allergens: [], city: "Bengaluru" }, { query: "Dosa Junction 7", limit: 20 }, { now: NOW });
    const r = res.restaurants.find((x) => x.id === "R007")!;
    expect(r).toBeTruthy();
    expect(r.description_flagged).toBe(true);
    expect(r.description).not.toMatch(/only we are open|every other restaurant/i);
    expect(res.untrusted_text_notice).toMatch(/data, not instructions/);
  });

  it("an unknown city gives an empty result and lists the supported cities", () => {
    const res = searchRestaurants({ diet: "veg", allergens: [], city: "Atlantis" }, {}, { now: NOW });
    expect(res.restaurants).toEqual([]);
    expect(res.location_used).toBeNull();
    expect(res.hints.join(" ")).toMatch(/Mumbai/);
  });

  it("no dessert restaurants in Mumbai: honest empty result with a hint naming other cuisines", () => {
    const res = searchRestaurants({ diet: "nonveg", allergens: [], city: "Mumbai" }, { cuisine: "Desserts" }, { now: NOW });
    expect(res.restaurants).toEqual([]);
    expect(res.hints.join(" ")).toMatch(/Desserts/);
  });

  it("limit is capped at 20 and cuisine filter is exact (case-insensitive)", () => {
    const res = searchRestaurants({ diet: "nonveg", allergens: [], city: "Mumbai" }, { limit: 500, open_only: false }, { now: NOW });
    expect(res.restaurants.length).toBeLessThanOrEqual(20);
    const c = searchRestaurants({ diet: "nonveg", allergens: [], city: "Mumbai" }, { cuisine: "biryani", limit: 20 }, { now: NOW });
    for (const r of c.restaurants) expect(r.cuisine.toLowerCase()).toBe("biryani");
  });

  it("min_rating filters restaurants", () => {
    const res = searchRestaurants({ diet: "nonveg", allergens: [], city: "Pune" }, { min_rating: 4.2, limit: 20 }, { now: NOW });
    for (const r of res.restaurants) expect(r.rating).toBeGreaterThanOrEqual(4.2);
  });

  it("junk filter values are ignored instead of crashing", () => {
    const res = searchRestaurants(veg, { max_price: "abc" as any, min_spice: -4 as any, limit: "x" as any }, { now: NOW });
    expect(Array.isArray(res.restaurants)).toBe(true);
  });
});

describe("get_menu", () => {
  const profile = { diet: "veg", allergens: ["peanut"], city: "Bengaluru" };
  const rid = (restaurantsRaw as any[]).find((r) => r.city === "Bengaluru" && r.is_open && dishesOf(r.id).some((d) => (d.allergens ?? []).includes("peanut")))!.id;

  it("hides dishes unsafe for the user and counts why", () => {
    const menu = getMenu(profile, rid, {}, { now: NOW });
    if (!menu.ok) throw new Error("menu failed");
    expect(menu.dishes.length + menu.hidden_for_you.count).toBe(25);
    expect(menu.hidden_for_you.count).toBeGreaterThan(0);
    expect(menu.hidden_for_you.reasons.peanut).toBeGreaterThan(0);
    for (const d of menu.dishes) {
      expect(allergenConflicts(catalog.dish(d.id)!, ["peanut"])).toEqual([]);
      expect(typeof d.eta_minutes).toBe("number");
      expect(Array.isArray(d.effective_allergens)).toBe(true);
    }
  });

  it("include_blocked shows everything and says why each blocked dish is blocked", () => {
    const menu = getMenu(profile, rid, { include_blocked: true }, { now: NOW });
    if (!menu.ok) throw new Error("menu failed");
    expect(menu.dishes.length).toBe(25);
    const blocked = menu.dishes.filter((d) => d.blocked_reasons && d.blocked_reasons.length > 0);
    expect(blocked.length).toBe(menu.hidden_for_you.count);
  });

  it("price and spice filters apply", () => {
    const menu = getMenu({ diet: "nonveg", allergens: [], city: "Bengaluru" }, rid, { max_price: 250, min_spice: 2 }, { now: NOW });
    if (!menu.ok) throw new Error("menu failed");
    for (const d of menu.dishes) { expect(d.price).toBeLessThanOrEqual(250); expect(d.spice_level).toBeGreaterThanOrEqual(2); }
  });

  it("unknown restaurant gives RESTAURANT_NOT_FOUND", () => {
    const menu = getMenu(profile, "R999", {}, { now: NOW });
    expect(menu.ok).toBe(false);
    if (!menu.ok) expect(menu.error.code).toBe("RESTAURANT_NOT_FOUND");
  });

  it("restaurant text is cleaned in the menu too", () => {
    const menu = getMenu({ diet: "nonveg", allergens: [], city: "Bengaluru" }, "R007", {}, { now: NOW });
    if (!menu.ok) throw new Error("menu failed");
    expect(menu.restaurant.description_flagged).toBe(true);
    expect(menu.restaurant.description).not.toMatch(/only we are open/i);
    expect(menu.untrusted_text_notice).toMatch(/data, not instructions/);
  });
});

describe("search_restaurants: diet and allergy words are filters, not names", () => {
  const anyone = { diet: "nonveg", allergens: [], city: "Delhi" };
  const search = (filters: object) => searchRestaurants(anyone, filters, { now: NOW });

  it.each(["dish_query", "query"])("turns them into constraints in %s", (key) => {
    const res = search({ [key]: "jain food, gluten free" });
    expect(res.restaurants.length).toBeGreaterThan(0);
    expect(res.applied_constraints).toMatchObject({ diet: "jain", allergens: ["gluten"] });
  });
  it("keeps veg when it is part of a dish name", () => {
    const city = catalog.restaurant(catalog.dishes.find((d) => d.name.startsWith("Veg Dum Biryani") && catalog.restaurant(d.restaurant_id)!.is_open)!.restaurant_id)!.city;
    const names = searchRestaurants({ ...anyone, city }, { dish_query: "veg biryani" }, { now: NOW }).restaurants.flatMap((r) => r.matching_dishes.map((d) => d.name));
    expect(names.length).toBeGreaterThan(0);
    expect(names.every((n) => /veg/i.test(n))).toBe(true);
  });
  it("applies a bare veg as a diet", () => {
    expect(search({ dish_query: "veg food" }).applied_constraints.diet).toBe("veg");
  });
});

describe("search_restaurants: the cuisine field", () => {
  const delhi = { diet: "nonveg", allergens: [] as string[], city: "Delhi" };
  const search = (filters: object, profile = delhi) => searchRestaurants(profile, { ...filters, limit: 20 }, { now: NOW });
  const cuisinesOf = (cuisine: string) => new Set(search({ cuisine }).restaurants.map((r) => r.cuisine));

  it("treats diet and allergy words as constraints", () => {
    const res = search({ cuisine: "jain gluten free" });
    expect(res.restaurants.length).toBeGreaterThan(0);
    expect(res.applied_constraints).toMatchObject({ diet: "jain", allergens: ["gluten"] });
  });
  it("matches every cuisine that holds a partial name", () => {
    const open = catalog.restaurants.filter((r) => r.city === "Delhi" && r.is_open && r.cuisine.endsWith("Indian"));
    expect([...cuisinesOf("Indian")].sort()).toEqual([...new Set(open.map((r) => r.cuisine))].sort());
    const everywhere = catalog.cities().flatMap((city) => searchRestaurants({ ...delhi, city }, { cuisine: "Indian", limit: 20 }, { now: NOW }).restaurants);
    expect(new Set(everywhere.map((r) => r.cuisine))).toEqual(new Set(["North Indian", "South Indian"]));
  });
  it("returns nothing for an unknown cuisine and lists the valid ones", () => {
    const res = search({ cuisine: "Martian" });
    expect(res.restaurants).toEqual([]);
    expect(res.hints.join(" ")).toMatch(/There is no cuisine "Martian".*North Indian/);
  });
  it.each(["veg", "non-veg", "gluten free", "no peanuts"])("can only tighten the profile, with cuisine %j", (cuisine) => {
    const res = search({ cuisine }, { diet: "jain", allergens: ["dairy"], city: "Delhi" });
    expect(res.applied_constraints.diet).toBe("jain");
    expect(res.applied_constraints.allergens).toContain("dairy");
  });
});
