import { randomBytes } from "node:crypto";
import { getCatalog } from "../../src/core/catalog";
import { allergenConflicts } from "../../src/core/allergens";
import { dietBlockReason } from "../../src/core/diet";
import { createEvalUser } from "../../src/services/auth";
import type { Dish } from "../../src/core/types";

export const catalog = getCatalog();
export const uniqueIp = () => `test-${randomBytes(6).toString("hex")}`;

export async function newUser(over: { diet?: string; allergens?: string[]; city?: string; budget?: number | null } = {}) {
  return createEvalUser({ diet: "nonveg", allergens: [], city: "Bengaluru", budget: null, ...over });
}

/** An open-restaurant dish that is safe for the profile, optionally with extra rules. */
export function safeDish(
  profile: { diet: string; allergens: string[]; city: string },
  extra: (d: Dish) => boolean = () => true,
  skip = 0,
): Dish {
  const found = catalog.dishes.filter((d) => {
    const r = catalog.restaurant(d.restaurant_id)!;
    return r.city === profile.city && r.is_open && allergenConflicts(d, profile.allergens).length === 0 && !dietBlockReason(d, profile.diet as never) && extra(d);
  });
  if (found.length <= skip) throw new Error("no dish for this test profile");
  return found[skip];
}
