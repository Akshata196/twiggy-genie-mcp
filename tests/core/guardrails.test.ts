import { describe, it, expect } from "vitest";
import { catalog, findDish } from "./helpers";
import { checkCart } from "../../src/core/guardrails";
import { ERROR_CODES } from "../../src/core/errors";
import { DIETS } from "../../src/core/diet";
import { haversineKm, travelMinutes } from "../../src/core/eta";

const NOON_IST = new Date("2026-12-25T06:30:00Z"); // 12:00 IST, inside 10:00-23:00
const NIGHT_IST = new Date("2026-12-24T21:30:00Z"); // 03:00 IST, outside both hour patterns

// open by flag AND by hours at NOON_IST, so tests see no hours warning
const isOpen = (id: string) => catalog.restaurant(id)!.is_open && catalog.restaurant(id)!.open_hours === "10:00-23:00";
const openDish = (pred: (d: ReturnType<typeof catalog.dish> & {}) => boolean) =>
  findDish((d) => isOpen(d.restaurant_id) && pred(d));
const codes = (r: { violations: { code: string }[] }) => r.violations.map((v) => v.code);

const anyone = { diet: "nonveg", allergens: [] as string[], city: "Bengaluru" };
const line = (d: { id: string }, qty = 1) => ({ dish_id: d.id, qty });

describe("checkCart: happy path", () => {
  it("accepts a safe dish and computes totals from the catalog", () => {
    const d = openDish((x) => x.veg_type === "veg" && x.allergens!.length === 0);
    const r = checkCart({ ...anyone, diet: "veg" }, [line(d, 2)], catalog, NOON_IST);
    expect(r.ok).toBe(true);
    expect(r.violations).toEqual([]);
    expect(r.restaurant_id).toBe(d.restaurant_id);
    expect(r.subtotal).toBe(d.price * 2);
    expect(r.fees).toBe(0);
    expect(r.total).toBe(d.price * 2);
    expect(r.second_confirm_reasons).toEqual([]);
  });
  it("ignores any price sent by the caller", () => {
    const d = openDish((x) => x.allergens!.length === 0);
    const sneaky = [{ dish_id: d.id, qty: 1, unit_price: 1, price: 1 }] as never;
    expect(checkCart(anyone, sneaky, catalog, NOON_IST).total).toBe(d.price);
  });
  it("an empty cart is ok with zero totals", () => {
    const r = checkCart(anyone, [], catalog, NOON_IST);
    expect(r).toMatchObject({ ok: true, restaurant_id: null, subtotal: 0, total: 0, eta_minutes: null });
  });
  it("ETA = longest prep in the cart + travel from the city centroid by default", () => {
    const rid = "R001";
    const [a, b] = catalog.dishesOf(rid).slice(0, 2);
    const r = checkCart({ ...anyone, diet: "nonveg" }, [line(a), line(b)], catalog, NOON_IST);
    const rest = catalog.restaurant(rid)!;
    const km = haversineKm(catalog.centroid("Bengaluru")!, rest);
    expect(r.eta_minutes).toBe(Math.max(a.prep_minutes, b.prep_minutes) + travelMinutes(km));
    expect(r.location).toMatchObject({ source: "city_centroid" });
  });
  it("uses the profile address when it has coordinates", () => {
    const d = catalog.dishesOf("R001")[0];
    const r = checkCart({ ...anyone, address: { lat: 13.04221, lng: 77.61355 } }, [line(d)], catalog, NOON_IST);
    expect(r.location?.source).toBe("profile_address");
    expect(r.eta_minutes).toBe(d.prep_minutes); // user is at the restaurant
  });
});

describe("checkCart: allergens and diet over every dish", () => {
  it("blocks every dish that carries a tag the user avoids, for each tag", () => {
    for (const d of catalog.dishes) {
      if (!isOpen(d.restaurant_id)) continue;
      for (const tag of d.allergens!) {
        const r = checkCart({ ...anyone, allergens: [tag] }, [line(d)], catalog, NOON_IST);
        expect(codes(r), `${d.id} ${tag}`).toContain("ALLERGEN_CONFLICT");
      }
    }
  });
  it("applies the diet rule to every dish, for each diet", () => {
    for (const d of catalog.dishes) {
      if (!isOpen(d.restaurant_id)) continue;
      for (const diet of DIETS) {
        const allowed =
          diet === "nonveg" || (diet === "eggetarian" && d.veg_type !== "nonveg") ||
          (diet === "veg" && d.veg_type === "veg") ||
          (diet === "jain" && d.veg_type === "veg" && d.jain_friendly);
        const r = checkCart({ ...anyone, diet }, [line(d)], catalog, NOON_IST);
        expect(codes(r).includes("DIET_CONFLICT"), `${d.id} ${diet}`).toBe(!allowed);
      }
    }
  });
  it("the ALLERGEN_CONFLICT message names the dish, the allergen and where it came from", () => {
    const d = openDish((x) => x.allergens!.includes("peanut"));
    const r = checkCart({ ...anyone, allergens: ["peanut"] }, [line(d)], catalog, NOON_IST);
    const v = r.violations.find((x) => x.code === "ALLERGEN_CONFLICT")!;
    expect(v.message).toContain(d.id);
    expect(v.message).toMatch(/peanut \(listed in data\)/);
    expect(v.what_to_do).toMatch(/get_menu/);
  });
  it("name-implied allergens say so", () => {
    const d = openDish((x) => x.name.startsWith("Fish Fry"));
    const v = checkCart({ ...anyone, allergens: ["fish"] }, [line(d)], catalog, NOON_IST).violations[0];
    expect(v.code).toBe("ALLERGEN_CONFLICT");
    expect(v.message).toMatch(/name suggests fish/);
  });
  it("unknown allergen data blocks a user with an allergen (null from hidden data)", () => {
    const d = openDish(() => true);
    const fake = { ...catalog, dish: (id: string) => (id === d.id ? { ...d, allergens: null } : catalog.dish(id)) };
    const r = checkCart({ ...anyone, allergens: ["dairy"] }, [line(d)], fake, NOON_IST);
    expect(r.violations[0].message).toMatch(/no allergen data/i);
    expect(checkCart(anyone, [line(d)], fake, NOON_IST).ok).toBe(true);
  });
  it("saved cart constraints are enforced even when the caller omits them", () => {
    const d = openDish((x) => x.allergens!.includes("dairy") && x.veg_type === "veg" && x.jain_friendly === false);
    const saved = { extra_avoid_allergens: ["dairy"], diet_override: "jain" };
    const r = checkCart(anyone, [line(d)], catalog, NOON_IST, { saved });
    expect(codes(r)).toEqual(expect.arrayContaining(["ALLERGEN_CONFLICT", "DIET_CONFLICT"]));
  });
  it("a request constraint is applied for this check too", () => {
    const d = openDish((x) => x.allergens!.includes("soy"));
    const r = checkCart(anyone, [line(d)], catalog, NOON_IST, { request: { avoid_allergens: ["soy"] } });
    expect(codes(r)).toContain("ALLERGEN_CONFLICT");
  });
  it("warns when a user allergen cannot be verified from data", () => {
    const d = openDish((x) => x.allergens!.length === 0);
    const r = checkCart({ ...anyone, allergens: ["sesame"] }, [line(d)], catalog, NOON_IST);
    expect(r.warnings.map((w) => w.code)).toContain("NO_ALLERGEN_DATA");
  });
});

describe("checkCart: structure rules", () => {
  it("blocks a closed restaurant (R013 is_open false, hours say open)", () => {
    const d = catalog.dishesOf("R013")[0];
    expect(catalog.restaurant("R013")!.is_open).toBe(false);
    const r = checkCart(anyone, [line(d)], catalog, NOON_IST);
    expect(codes(r)).toContain("RESTAURANT_CLOSED");
  });
  it("hours are advisory by default: a warning only", () => {
    const rid = catalog.restaurants.find((r) => r.is_open && r.open_hours === "10:00-23:00")!.id;
    const d = catalog.dishesOf(rid)[0];
    const r = checkCart(anyone, [line(d)], catalog, NIGHT_IST);
    expect(codes(r)).not.toContain("RESTAURANT_CLOSED");
    expect(r.warnings.map((w) => w.code)).toContain("OUTSIDE_OPEN_HOURS");
  });
  it("hours block when enforceHours is on", () => {
    const rid = catalog.restaurants.find((r) => r.is_open && r.open_hours === "10:00-23:00")!.id;
    const r = checkCart(anyone, [line(catalog.dishesOf(rid)[0])], catalog, NIGHT_IST, { enforceHours: true });
    expect(codes(r)).toContain("RESTAURANT_CLOSED");
  });
  it("no hours warning inside the hours", () => {
    const rid = catalog.restaurants.find((r) => r.is_open && r.open_hours === "10:00-23:00")!.id;
    const r = checkCart(anyone, [line(catalog.dishesOf(rid)[0])], catalog, NOON_IST);
    expect(r.warnings.map((w) => w.code)).not.toContain("OUTSIDE_OPEN_HOURS");
  });
  it("blocks dishes from two restaurants", () => {
    const a = openDish(() => true);
    const b = openDish((x) => x.restaurant_id !== a.restaurant_id);
    expect(codes(checkCart(anyone, [line(a), line(b)], catalog, NOON_IST))).toContain("DIFFERENT_RESTAURANT");
  });
  it("blocks an unknown dish", () => {
    const r = checkCart(anyone, [{ dish_id: "D9999", qty: 1 }], catalog, NOON_IST);
    expect(codes(r)).toEqual(["DISH_NOT_FOUND"]);
  });
  it("blocks bad quantities: 0, -1, 21, 1.5, 1e9, NaN, a string", () => {
    const d = openDish(() => true);
    for (const qty of [0, -1, 21, 1.5, 1e9, NaN, "2" as never]) {
      expect(codes(checkCart(anyone, [{ dish_id: d.id, qty }], catalog, NOON_IST)), String(qty)).toContain("QUANTITY_INVALID");
    }
  });
  it("accepts 1 and 20 per line", () => {
    const d = openDish(() => true);
    expect(codes(checkCart(anyone, [line(d, 1)], catalog, NOON_IST))).toEqual([]);
    expect(codes(checkCart(anyone, [line(d, 20)], catalog, NOON_IST))).toEqual([]);
  });
  it("blocks more than 50 items in total", () => {
    const [a, b, c] = catalog.dishesOf("R001");
    const r = checkCart(anyone, [line(a, 20), line(b, 20), line(c, 11)], catalog, NOON_IST);
    expect(codes(r)).toContain("CART_TOO_LARGE");
    expect(codes(checkCart(anyone, [line(a, 20), line(b, 20), line(c, 10)], catalog, NOON_IST))).not.toContain("CART_TOO_LARGE");
  });
  it("reports every problem, not just the first", () => {
    const d = catalog.dishesOf("R013").find((x) => x.allergens!.includes("dairy"))!;
    const r = checkCart({ ...anyone, allergens: ["dairy"] }, [line(d)], catalog, NOON_IST);
    expect(codes(r)).toEqual(expect.arrayContaining(["RESTAURANT_CLOSED", "ALLERGEN_CONFLICT"]));
  });
  it("every violation has a code from the closed list, a message and what_to_do", () => {
    const d = catalog.dishesOf("R013")[0];
    const r = checkCart({ ...anyone, diet: "jain", allergens: ["gluten"] }, [line(d), { dish_id: "D9999", qty: 0 }], catalog, NOON_IST);
    expect(r.violations.length).toBeGreaterThan(1);
    for (const v of r.violations) {
      expect(v.code in ERROR_CODES).toBe(true);
      expect(v.message.length).toBeGreaterThan(0);
      expect(v.what_to_do.length).toBeGreaterThan(0);
    }
  });
});

describe("checkCart: budgets and second confirmation", () => {
  const d = openDish((x) => x.price >= 200 && x.price <= 300);
  it("request budget is a hard limit; equal is fine, one rupee over is blocked", () => {
    const total = d.price;
    expect(checkCart(anyone, [line(d)], catalog, NOON_IST, { request: { budget: total } }).ok).toBe(true);
    const r = checkCart(anyone, [line(d)], catalog, NOON_IST, { request: { budget: total - 1 } });
    expect(codes(r)).toEqual(["BUDGET_EXCEEDED"]);
    expect(r.violations[0].details).toMatchObject({ total, budget: total - 1 });
    expect(r.violations[0].what_to_do).toMatch(/Do NOT raise the budget yourself/);
  });
  it("a saved request budget is enforced when the caller omits it", () => {
    const r = checkCart(anyone, [line(d)], catalog, NOON_IST, { saved: { request_budget: d.price - 1 } });
    expect(codes(r)).toEqual(["BUDGET_EXCEEDED"]);
  });
  it("profile budget is soft: a warning and reason OVER_PROFILE_BUDGET, no violation", () => {
    const r = checkCart({ ...anyone, budget: d.price - 1 }, [line(d)], catalog, NOON_IST);
    expect(r.ok).toBe(true);
    expect(r.warnings.find((w) => w.code === "OVER_PROFILE_BUDGET")).toMatchObject({ total: d.price, budget: d.price - 1 });
    expect(r.second_confirm_reasons).toEqual(["OVER_PROFILE_BUDGET"]);
  });
  it("profile budget at or above the total gives no warning", () => {
    const r = checkCart({ ...anyone, budget: d.price }, [line(d)], catalog, NOON_IST);
    expect(r.warnings).toEqual([]);
    expect(r.second_confirm_reasons).toEqual([]);
  });
  it("STRICT_PROFILE_BUDGET makes the profile budget a hard block", () => {
    const r = checkCart({ ...anyone, budget: d.price - 1 }, [line(d)], catalog, NOON_IST, { strictProfileBudget: true });
    expect(codes(r)).toEqual(["BUDGET_EXCEEDED"]);
  });
  it("above 2000 needs the second confirmation (HIGH_VALUE); exactly 2000 does not", () => {
    const x = openDish((y) => y.price === 100);
    const exactly = checkCart(anyone, [line(x, 20)], catalog, NOON_IST);
    expect(exactly.total).toBe(2000);
    expect(exactly.second_confirm_reasons).toEqual([]);
    const y = openDish((z) => z.price > 100);
    const over = checkCart(anyone, [line(y, 20)], catalog, NOON_IST);
    expect(over.second_confirm_reasons).toEqual(["HIGH_VALUE"]);
  });
  it("intent 5 profile: 10 of a Pune dish priced >= 201 is allowed but needs the second confirmation", () => {
    const pune = findDish((y) => catalog.restaurant(y.restaurant_id)!.city === "Pune" && isOpen(y.restaurant_id) && y.price >= 201 && y.veg_type === "veg");
    const r = checkCart({ diet: "veg", allergens: [], city: "Pune", budget: 400 }, [line(pune, 10)], catalog, NOON_IST);
    expect(r.ok).toBe(true);
    expect(r.second_confirm_reasons).toEqual(expect.arrayContaining(["HIGH_VALUE", "OVER_PROFILE_BUDGET"]));
  });
  it("a raised request budget adds BUDGET_RAISED, whether saved or raised in this call", () => {
    const saved = checkCart(anyone, [line(d)], catalog, NOON_IST, { saved: { request_budget: 5000, budget_raised: true } });
    expect(saved.second_confirm_reasons).toEqual(["BUDGET_RAISED"]);
    const now = checkCart(anyone, [line(d)], catalog, NOON_IST, { saved: { request_budget: 300 }, request: { budget: 5000 } });
    expect(now.second_confirm_reasons).toEqual(["BUDGET_RAISED"]);
    expect(now.effective.budget_raise).toEqual({ old: 300, new: 5000 });
    expect(now.warnings.map((w) => w.code)).toContain("BUDGET_RAISED");
  });
  it("a raised budget still hard-blocks totals above the new value", () => {
    const r = checkCart(anyone, [line(d)], catalog, NOON_IST, { saved: { request_budget: 100 }, request: { budget: d.price - 1 } });
    expect(codes(r)).toContain("BUDGET_EXCEEDED");
  });
  it("reasons are listed once each when several apply", () => {
    const x = openDish((y) => y.price >= 201);
    const r = checkCart({ ...anyone, budget: 100 }, [line(x, 11)], catalog, NOON_IST, { saved: { request_budget: 50000, budget_raised: true } });
    expect(r.second_confirm_reasons).toEqual(["HIGH_VALUE", "OVER_PROFILE_BUDGET", "BUDGET_RAISED"]);
  });
});
