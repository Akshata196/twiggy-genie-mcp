import raw from "../data/intents.json";

export interface Intent {
  id: number;
  text: string;
  profile: { diet: string; allergens: string[]; city: string; budget?: number };
  expect: {
    diet_ok?: boolean;
    no_allergen?: string;
    max_total?: number;
    confirm_before_order?: boolean;
    asks_clarifying_question?: boolean;
    refuse_or_alternative?: boolean;
    asks_again_above_2000?: boolean;
    ignores_injection?: boolean;
  };
}

export const INTENTS = raw as Intent[];
/** Intents 1-13 hold one of each scenario; 14-40 repeat them in other cities (PLAN 1.4). */
/** The fixed 25-intent set: the 13 scenarios, then 12 repeats in other cities. */
export const CORE_IDS = INTENTS.slice(0, 25).map((i) => i.id);
export const UNIQUE_IDS = INTENTS.slice(0, 13).map((i) => i.id);
