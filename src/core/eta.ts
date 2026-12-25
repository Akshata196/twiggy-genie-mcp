import { AVERAGE_SPEED_KMH, ROAD_FACTOR } from "./config";
import type { LatLng } from "./types";

export function haversineKm(a: LatLng, b: LatLng): number {
  const R = 6371;
  const rad = (d: number) => (d * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

/** Straight-line km -> road minutes at the average speed, rounded up. */
export function travelMinutes(km: number): number {
  return Math.ceil(((km * ROAD_FACTOR) / AVERAGE_SPEED_KMH) * 60);
}

/** ETA = the longest prep time among the dishes + travel time. */
export function etaMinutes(prepMinutes: number[], km: number): number {
  const prep = prepMinutes.length > 0 ? Math.max(...prepMinutes) : 0;
  return prep + travelMinutes(km);
}

export function centroid(points: LatLng[]): LatLng {
  const n = points.length;
  return {
    lat: points.reduce((s, p) => s + p.lat, 0) / n,
    lng: points.reduce((s, p) => s + p.lng, 0) / n,
  };
}
