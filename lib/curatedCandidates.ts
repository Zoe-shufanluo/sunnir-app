/**
 * Curated MVP candidate layer.
 *
 * Turns the curated Auckland places dataset (`data/aucklandPlaces.v0_4.ts`)
 * into distance-scored candidates suitable for the SunNir recommendation UI.
 *
 * Scope of this module:
 *   - Eligibility filtering (status/recommendable/coords)
 *   - Distance calculation via Haversine (from lib/places)
 *   - Radius filtering (2 / 5 / 10 / 20 km)
 *   - Category filtering (public filter set, uses curated category + categories[])
 *   - Distance-ascending sort
 *
 * Explicitly OUT of scope for Phase 1 (do NOT add here):
 *   - Weather / Sun Score
 *   - Priority weighting
 *   - curationScore weighting
 *   - Mood-based scoring
 *   - Any UI concerns
 *
 * Designed to be enriched by the next phase (weather layer) without needing to
 * rewrite this filtering step: callers can post-process `CuratedCandidate[]`
 * into a weather-scored shape.
 */

import {
  calculateDistanceKm,
  getAllPlaces,
  type AucklandPlace,
  type PlaceCategory,
  type PlacePriority,
} from "./places";

/** Public-facing category filter values shown to end users. */
export const PUBLIC_FILTER_CATEGORIES = [
  "any",
  "beach",
  "park",
  "walk",
  "viewpoint",
  "cafe",
  "shop",
  "hidden_gem",
] as const;

export type PublicFilterCategory = (typeof PUBLIC_FILTER_CATEGORIES)[number];

/** Radius options exposed to the user, in kilometres. */
export const RADIUS_OPTIONS_KM = [2, 5, 10, 20] as const;

export type RadiusOptionKm = (typeof RADIUS_OPTIONS_KM)[number];

/**
 * Shape returned by the candidate layer. Kept intentionally slim; downstream
 * phases (weather enrichment, ranking, UI) can extend this without changing
 * the filter logic.
 */
export interface CuratedCandidate {
  id: string;
  name: string;
  suburb: string;
  category: PlaceCategory;
  categories: PlaceCategory[];
  latitude: number;
  longitude: number;
  distanceKm: number;
  bestFor: string[];
  vibe: string[];
  bestTime: string[];
  shortDescription?: string;
  googleMapsUrl: string;
  priority: PlacePriority;
  curationScore?: number;
}

export interface CuratedCandidateOptions {
  /** Filter to places within this many kilometres of (userLat, userLng). */
  radiusKm?: number;
  /** Filter by curated category. "any" or undefined = no category filter. */
  category?: PublicFilterCategory;
}

function isFiniteNumber(n: unknown): n is number {
  return typeof n === "number" && Number.isFinite(n);
}

/**
 * Eligibility rules (Phase 1):
 *   - status === "approved"
 *   - recommendable === true            (mibo-coffee is flagged false in source)
 *   - latitude and longitude finite
 */
export function isEligibleCandidate(p: AucklandPlace): boolean {
  return (
    p.status === "approved" &&
    p.recommendable === true &&
    isFiniteNumber(p.latitude) &&
    isFiniteNumber(p.longitude)
  );
}

/** Return the eligible curated places (no distance/category filtering). */
export function getEligiblePlaces(): AucklandPlace[] {
  return getAllPlaces().filter(isEligibleCandidate);
}

/**
 * True if the place matches the given public filter category.
 * "any" matches everything. Any other category matches the primary `category`
 * OR the secondary `categories[]` list — never `googlePrimaryType`.
 */
export function placeMatchesCategory(
  place: AucklandPlace,
  category: PublicFilterCategory
): boolean {
  if (category === "any") return true;
  if (place.category === category) return true;
  return place.categories.includes(category);
}

function toCandidate(
  place: AucklandPlace,
  distanceKm: number
): CuratedCandidate {
  return {
    id: place.id,
    name: place.name,
    suburb: place.suburb,
    category: place.category,
    categories: place.categories,
    latitude: place.latitude,
    longitude: place.longitude,
    distanceKm,
    bestFor: place.bestFor,
    vibe: place.vibe,
    bestTime: place.bestTime,
    ...(place.shortDescription !== undefined && {
      shortDescription: place.shortDescription,
    }),
    googleMapsUrl: place.googleMapsUrl,
    priority: place.priority,
    ...(place.curationScore !== undefined && {
      curationScore: place.curationScore,
    }),
  };
}

/**
 * Main entry point.
 *
 * Given the user's location and optional radius/category filters, return the
 * eligible curated candidates sorted by distance ascending. No weather, no
 * scoring, no priority weighting — just filter + sort by distance.
 */
export function getCuratedCandidates(
  userLat: number,
  userLng: number,
  opts: CuratedCandidateOptions = {}
): CuratedCandidate[] {
  if (!isFiniteNumber(userLat) || !isFiniteNumber(userLng)) return [];

  const { radiusKm, category = "any" } = opts;
  const radiusIsActive =
    typeof radiusKm === "number" && Number.isFinite(radiusKm) && radiusKm > 0;

  const eligible = getEligiblePlaces();

  const scored: CuratedCandidate[] = [];
  for (const place of eligible) {
    if (!placeMatchesCategory(place, category)) continue;
    const distanceKm = calculateDistanceKm(
      userLat,
      userLng,
      place.latitude,
      place.longitude
    );
    if (!Number.isFinite(distanceKm)) continue;
    if (radiusIsActive && distanceKm > (radiusKm as number)) continue;
    scored.push(toCandidate(place, distanceKm));
  }

  scored.sort((a, b) => a.distanceKm - b.distanceKm);
  return scored;
}
