import { getProfile } from "./profile";
import { getMenu, searchRestaurants, type MenuFilters, type SearchFilters } from "./search";
import { readSettings } from "./settings";
import { fail, type Result } from "./types";

// Search and menu for a logged-in user: load their profile, then run the pure search.

export async function searchForUser(userId: string, filters: SearchFilters = {}) {
  const profile = await getProfile(userId);
  if (!profile) return fail("UNAUTHORIZED", "This account no longer exists.");
  return { ok: true as const, ...searchRestaurants(profile, filters, { enforceHours: readSettings().enforceHours }) };
}

export async function menuForUser(userId: string, restaurantId: string, filters: MenuFilters = {}): Promise<Result<Record<string, unknown>>> {
  const profile = await getProfile(userId);
  if (!profile) return fail("UNAUTHORIZED", "This account no longer exists.");
  return getMenu(profile, restaurantId, filters, { enforceHours: readSettings().enforceHours });
}
