import { canonicalAllergens, unverifiableAllergens } from "./allergens";
import { normalizeDiet, dietRank, stricterDiet } from "./diet";
import type { Diet, Warning } from "./types";

export interface ConstraintInput {
  profile: { diet?: string | null; allergens?: string[] | null };
  /** What the cart already remembers from earlier chat constraints. */
  saved?: {
    extra_avoid_allergens?: string[];
    diet_override?: string | null;
    request_budget?: number | null;
    budget_raised?: boolean;
  } | null;
  /** What this call says. */
  request?: { avoid_allergens?: string[]; diet?: string | null; budget?: number | null } | null;
}

export interface EffectiveConstraints {
  allergens: string[];
  diet: Diet;
  request_budget: number | null;
  budget_raised: boolean;
  budget_raise: { old: number; new: number } | null; // set only when THIS call raised the budget
  warnings: Warning[];
}

/**
 * Merges profile, saved cart constraints and the current request.
 * Allergens and diet can only tighten. The request budget can go down freely, or up
 * through an explicit new value, which is reported as a raise.
 */
export function mergeConstraints(input: ConstraintInput): EffectiveConstraints {
  const { profile, saved, request } = input;
  const warnings: Warning[] = [];

  // Allergens: union only.
  const allergens = canonicalAllergens([
    ...(profile.allergens ?? []),
    ...(saved?.extra_avoid_allergens ?? []),
    ...(request?.avoid_allergens ?? []),
  ]);
  const unverifiable = unverifiableAllergens(allergens);
  if (unverifiable.length > 0) {
    warnings.push({
      code: "NO_ALLERGEN_DATA",
      message: `No data for ${unverifiable.join(", ")}; checked by dish name only, cannot be verified.`,
      allergens: unverifiable,
    });
  }

  // Diet: the stricter one wins.
  let diet: Diet = normalizeDiet(profile.diet) ?? "nonveg";
  const savedDiet = normalizeDiet(saved?.diet_override);
  if (savedDiet) diet = stricterDiet(diet, savedDiet);
  if (request?.diet != null) {
    const asked = normalizeDiet(request.diet);
    if (!asked) {
      warnings.push({ code: "DIET_UNKNOWN_IGNORED", message: `Unknown diet "${request.diet}" was ignored; kept ${diet}.` });
    } else if (dietRank(asked) < dietRank(diet)) {
      warnings.push({
        code: "DIET_LOOSER_IGNORED",
        message: `Your diet is ${diet}, which is stricter than ${asked}, so I kept ${diet}.`,
      });
    } else {
      diet = asked;
    }
  }

  // Request budget.
  let request_budget = saved?.request_budget ?? null;
  let budget_raised = saved?.budget_raised ?? false;
  let budget_raise: { old: number; new: number } | null = null;
  if (request?.budget != null) {
    const b = request.budget;
    if (!Number.isInteger(b) || b <= 0) {
      warnings.push({ code: "BUDGET_INVALID_IGNORED", message: "The budget must be a positive whole number of rupees, so it was ignored." });
    } else {
      if (request_budget !== null && b > request_budget) {
        budget_raise = { old: request_budget, new: b };
        budget_raised = true;
        warnings.push({
          code: "BUDGET_RAISED",
          message: `The budget was raised from ₹${request_budget} to ₹${b}. The order will need a second confirmation.`,
          old_budget: request_budget,
          new_budget: b,
        });
      }
      request_budget = b;
    }
  }

  return { allergens, diet, request_budget, budget_raised, budget_raise, warnings };
}
