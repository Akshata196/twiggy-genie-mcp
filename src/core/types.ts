// Shapes of the dataset records and the small result types shared by src/core.

export type VegType = "veg" | "egg" | "nonveg";
export type Diet = "nonveg" | "eggetarian" | "veg" | "jain";

export interface Restaurant {
  id: string;
  name: string;
  city: string;
  cuisine: string;
  description: string; // already sanitised
  description_flagged: boolean;
  lat: number;
  lng: number;
  rating: number;
  open_hours: string;
  is_open: boolean;
  price_band: number;
}

export interface Dish {
  id: string;
  restaurant_id: string;
  name: string;
  veg_type: VegType;
  jain_friendly: boolean;
  spice_level: number;
  allergens: string[] | null; // null or undefined = unknown (fail safe), [] = verified free
  price: number;
  prep_minutes: number;
  rating: number;
}

export interface LatLng {
  lat: number;
  lng: number;
}

/** A warning is advice, not a block. Extra fields carry numbers for the caller. */
export interface Warning {
  code: string;
  message: string;
  [extra: string]: unknown;
}
