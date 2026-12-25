// All tunable numbers in one place (PLAN 2.4, 2.9). Environment flags are read by the
// service layer and passed into the pure functions, so src/core never touches process.env.

export const AVERAGE_SPEED_KMH = 25;
export const ROAD_FACTOR = 1.3;

export const MAX_QTY_PER_LINE = 20;
export const MAX_ITEMS_TOTAL = 50;
export const HIGH_VALUE_LIMIT = 2000; // rupees; strictly above this needs a second confirmation

// The brief defines no fees, so v1 charges none. Total = items + delivery fee + taxes.
export const DELIVERY_FEE = 0;
export const TAX_PERCENT = 0;

export const IST_OFFSET_MINUTES = 330; // India has no daylight saving
