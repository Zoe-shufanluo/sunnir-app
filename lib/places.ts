/**
 * Curated SunNir places data-access layer.
 *
 * Reads the auto-generated `data/aucklandPlaces.v0_4.ts` module and exposes
 * simple, side-effect-free helpers for the recommendation UI and API.
 *
 * NOTE: this file intentionally does not touch the existing recommendation
 * pipeline in `lib/recommend/` or `/suggest-place`.
 */

import {
  aucklandPlaces,
  type AucklandPlace,
  type PlaceCategory,
} from "@/data/aucklandPlaces.v0_4";

export type { AucklandPlace, PlaceCategory };
export type { PlacePriority } from "@/data/aucklandPlaces.v0_4";

const EARTH_RADIUS_KM = 6371;

/**
 * Return the full curated dataset (frozen copy of the source array).
 */
export function getAllPlaces(): AucklandPlace[] {
  return aucklandPlaces.slice();
}

/**
 * Return only places that are currently eligible for recommendation.
 * A place is recommendable if it is explicitly flagged (`recommendable: true`)
 * and has a valid latitude/longitude pair.
 */
export function getRecommendablePlaces(): AucklandPlace[] {
  return aucklandPlaces.filter(
    (p) =>
      p.recommendable === true &&
      Number.isFinite(p.latitude) &&
      Number.isFinite(p.longitude)
  );
}

/**
 * Filter by primary category. Also considers the secondary `categories[]`
 * list so a place tagged `["park", "viewpoint"]` matches both `park` and
 * `viewpoint` lookups.
 */
export function filterPlacesByCategory(
  category: PlaceCategory
): AucklandPlace[] {
  return getRecommendablePlaces().filter(
    (p) => p.category === category || p.categories.includes(category)
  );
}

/**
 * Haversine great-circle distance between two lat/lng points, in kilometres.
 */
export function calculateDistanceKm(
  userLat: number,
  userLng: number,
  placeLat: number,
  placeLng: number
): number {
  if (
    !Number.isFinite(userLat) ||
    !Number.isFinite(userLng) ||
    !Number.isFinite(placeLat) ||
    !Number.isFinite(placeLng)
  ) {
    return Number.POSITIVE_INFINITY;
  }

  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const phi1 = toRad(userLat);
  const phi2 = toRad(placeLat);
  const dPhi = toRad(placeLat - userLat);
  const dLambda = toRad(placeLng - userLng);

  const a =
    Math.sin(dPhi / 2) * Math.sin(dPhi / 2) +
    Math.cos(phi1) *
      Math.cos(phi2) *
      Math.sin(dLambda / 2) *
      Math.sin(dLambda / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return EARTH_RADIUS_KM * c;
}

/**
 * Return recommendable places within `radiusKm` of the user, sorted by
 * ascending distance. Each result carries a `distanceKm` field.
 */
export function filterPlacesByRadius(
  userLat: number,
  userLng: number,
  radiusKm: number
): Array<AucklandPlace & { distanceKm: number }> {
  if (!Number.isFinite(radiusKm) || radiusKm <= 0) return [];

  return getRecommendablePlaces()
    .map((p) => ({
      ...p,
      distanceKm: calculateDistanceKm(userLat, userLng, p.latitude, p.longitude),
    }))
    .filter((p) => p.distanceKm <= radiusKm)
    .sort((a, b) => a.distanceKm - b.distanceKm);
}
