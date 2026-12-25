// Closed list of error codes. Every code has a what_to_do so a model knows its next step.

export const ERROR_CODES = {
  DISH_NOT_FOUND: {
    what_to_do: "Use a dish id from get_menu or from matching_dishes in search_restaurants.",
  },
  QUANTITY_INVALID: {
    what_to_do: "Use a whole number from 1 to 20 for each dish. To remove a dish use add_to_cart with mode 'set' and quantity 0.",
  },
  CART_TOO_LARGE: {
    what_to_do: "A cart holds at most 50 items in total. Ask the user to reduce the quantities.",
  },
  DIFFERENT_RESTAURANT: {
    what_to_do: "A cart can hold dishes from one restaurant only. Ask the user whether to start a new cart, then call add_to_cart with replace_cart:true.",
  },
  RESTAURANT_CLOSED: {
    what_to_do: "This restaurant cannot take orders now. Search again for a restaurant that can_order and offer that instead.",
  },
  ALLERGEN_CONFLICT: {
    what_to_do: "Choose a different dish: call get_menu for this restaurant (safe dishes are shown by default).",
  },
  DIET_CONFLICT: {
    what_to_do: "Choose a different dish: call get_menu for this restaurant (dishes that fit the diet are shown by default).",
  },
  BUDGET_EXCEEDED: {
    what_to_do:
      "Do NOT raise the budget yourself. Tell the user the total and the budget, and ask whether they want to remove items or raise the budget. Only if the user gives you a new budget, pass it as `budget` to add_to_cart or preview_order.",
  },
} as const;

export type ErrorCode = keyof typeof ERROR_CODES;

export interface ErrorInfo {
  code: ErrorCode;
  message: string;
  what_to_do: string;
  details: Record<string, unknown>;
}

export function makeError(
  code: ErrorCode,
  message: string,
  details: Record<string, unknown> = {},
  what_to_do?: string,
): ErrorInfo {
  return { code, message, what_to_do: what_to_do ?? ERROR_CODES[code].what_to_do, details };
}
