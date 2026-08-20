/**
 * Strict validator for POST /api/recommend/curated.
 *
 * Contract:
 *   { lat: number, lng: number, radiusKm: 2|5|10|20, category: PublicFilterCategory }
 *
 * No optional fields, no coercion of unsupported values, no legacy fallbacks.
 * Matches the error-shape convention used by lib/validate.ts (BAD_REQUEST +
 * details) so the route can lift errors straight into `errorResponse`.
 */

import {
  PUBLIC_FILTER_CATEGORIES,
  RADIUS_OPTIONS_KM,
  type PublicFilterCategory,
  type RadiusOptionKm,
} from "@/lib/curatedCandidates";

const LAT_MIN = -90;
const LAT_MAX = 90;
const LNG_MIN = -180;
const LNG_MAX = 180;

export interface CuratedRecommendParams {
  lat: number;
  lng: number;
  radiusKm: RadiusOptionKm;
  category: PublicFilterCategory;
}

export type CuratedValidateResult =
  | { ok: true; params: CuratedRecommendParams }
  | { ok: false; code: "BAD_REQUEST"; message: string; details?: unknown };

function isFiniteNumber(x: unknown): x is number {
  return typeof x === "number" && Number.isFinite(x);
}

export function validateCuratedRecommendBody(
  body: unknown
): CuratedValidateResult {
  if (body == null || typeof body !== "object" || Array.isArray(body)) {
    return {
      ok: false,
      code: "BAD_REQUEST",
      message: "Body must be a JSON object",
      details: { reason: "invalid_body" },
    };
  }

  const b = body as Record<string, unknown>;

  const missing: string[] = [];
  for (const key of ["lat", "lng", "radiusKm", "category"]) {
    if (b[key] === undefined) missing.push(key);
  }
  if (missing.length > 0) {
    return {
      ok: false,
      code: "BAD_REQUEST",
      message: `Missing required field(s): ${missing.join(", ")}`,
      details: { missing },
    };
  }

  if (!isFiniteNumber(b.lat)) {
    return {
      ok: false,
      code: "BAD_REQUEST",
      message: "lat must be a finite number",
      details: { field: "lat" },
    };
  }
  if (b.lat < LAT_MIN || b.lat > LAT_MAX) {
    return {
      ok: false,
      code: "BAD_REQUEST",
      message: `lat must be between ${LAT_MIN} and ${LAT_MAX}`,
      details: { field: "lat", value: b.lat, min: LAT_MIN, max: LAT_MAX },
    };
  }

  if (!isFiniteNumber(b.lng)) {
    return {
      ok: false,
      code: "BAD_REQUEST",
      message: "lng must be a finite number",
      details: { field: "lng" },
    };
  }
  if (b.lng < LNG_MIN || b.lng > LNG_MAX) {
    return {
      ok: false,
      code: "BAD_REQUEST",
      message: `lng must be between ${LNG_MIN} and ${LNG_MAX}`,
      details: { field: "lng", value: b.lng, min: LNG_MIN, max: LNG_MAX },
    };
  }

  if (!isFiniteNumber(b.radiusKm) || !RADIUS_OPTIONS_KM.includes(b.radiusKm as RadiusOptionKm)) {
    return {
      ok: false,
      code: "BAD_REQUEST",
      message: `radiusKm must be one of: ${RADIUS_OPTIONS_KM.join(", ")}`,
      details: {
        field: "radiusKm",
        allowed: [...RADIUS_OPTIONS_KM],
        got: b.radiusKm,
      },
    };
  }

  if (
    typeof b.category !== "string" ||
    !PUBLIC_FILTER_CATEGORIES.includes(b.category as PublicFilterCategory)
  ) {
    return {
      ok: false,
      code: "BAD_REQUEST",
      message: `category must be one of: ${PUBLIC_FILTER_CATEGORIES.join(", ")}`,
      details: {
        field: "category",
        allowed: [...PUBLIC_FILTER_CATEGORIES],
        got: b.category,
      },
    };
  }

  return {
    ok: true,
    params: {
      lat: b.lat,
      lng: b.lng,
      radiusKm: b.radiusKm as RadiusOptionKm,
      category: b.category as PublicFilterCategory,
    },
  };
}
