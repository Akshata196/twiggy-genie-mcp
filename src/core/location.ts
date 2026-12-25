import type { Catalog } from "./catalog";
import type { LatLng } from "./types";

export type UserLocation = LatLng & { source: "profile_address" | "city_centroid" };

/** The profile address if it has coordinates, otherwise the centroid of the profile city (PLAN 2.9). */
export function resolveLocation(
  profile: { city?: string | null; address?: { lat: number; lng: number } | null },
  catalog: Catalog,
): UserLocation | null {
  const a = profile.address;
  if (a && Number.isFinite(a.lat) && Number.isFinite(a.lng)) return { lat: a.lat, lng: a.lng, source: "profile_address" };
  const c = profile.city ? catalog.centroid(profile.city) : undefined;
  return c ? { ...c, source: "city_centroid" } : null;
}
