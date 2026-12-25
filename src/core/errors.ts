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
  // Added in Phase 2 for the REST and service layer.
  INVALID_INPUT: {
    what_to_do: "Fix the input named in the message and try again. Do not guess values the user did not give.",
  },
  UNAUTHORIZED: {
    what_to_do: "Send a valid bearer token: log in, or get a test token from POST /api/eval/token.",
  },
  INVALID_CREDENTIALS: {
    what_to_do: "Check the email and password and try again.",
  },
  EMAIL_TAKEN: {
    what_to_do: "Log in with that email instead, or sign up with a different email.",
  },
  RATE_LIMITED: {
    what_to_do: "Wait for the number of seconds in Retry-After and try again. Do not retry in a tight loop.",
  },
  RESTAURANT_NOT_FOUND: {
    what_to_do: "Use a restaurant id from search_restaurants (for example R001).",
  },
  EMPTY_CART: {
    what_to_do: "The cart is empty. Ask the user what they want, search, then call add_to_cart before preview_order.",
  },
  CONFIRMATION_UNKNOWN: {
    what_to_do: "There is no such confirmation id for this user. Call preview_order to get a new one and show it to the user.",
  },
  CONFIRMATION_EXPIRED: {
    what_to_do: "The preview expired (10 minutes). Call preview_order again, show it to the user and ask for a fresh yes.",
  },
  CONFIRMATION_CART_CHANGED: {
    what_to_do: "The cart, the constraints or a newer preview replaced this id. Call preview_order again, show it to the user and ask for a fresh yes.",
  },
  SECOND_CONFIRMATION_REQUIRED: {
    what_to_do: "Show the user the exact total and the reasons, ask them to confirm again, then call place_order again with the same confirmation_id and confirm_total equal to that total.",
  },
  ORDER_NOT_FOUND: {
    what_to_do: "Use an order id returned by place_order, or leave order_id out to use the latest order.",
  },
  CANNOT_CANCEL_NOW: {
    what_to_do: "Orders can be cancelled only while PLACED or ACCEPTED. Tell the user it is too late and show the current status with track_order.",
  },
  // Added in Phase 3: an unexpected server failure. The message never carries internal details.
  INTERNAL_ERROR: {
    what_to_do: "This is a problem on our side. Wait a few seconds and try once more. If it fails again, tell the user the service has a problem and do not keep retrying.",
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
