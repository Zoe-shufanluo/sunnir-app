/**
 * Public API DTO for POST /api/recommend/curated.
 *
 * Maps the internal `CuratedRecommendationResult` (which references full
 * ranked candidates carrying weather, scoring, and lookup metadata) into a
 * stable, product-oriented response shape.
 *
 * Rules:
 *   - Never invent weather fields; use only what NormalizedWeather actually
 *     exposes (temperatureC, cloudPct, precipMm, condition, observedAt, provider).
 *   - Do not expose implementation-only fields (weatherLookupLat/Lng,
 *     scoringStatus, raw provider response, etc.).
 *   - Preserve tier ordering emitted by the ranking layer; do not resort.
 *   - Do not blend primary + fallback into a single "Top N" list.
 *
 * Phase 7 tightening: fields that the current UI does not consume have been
 * removed from the public DTO to keep the wire contract minimal and stable.
 * Removed: priority, finalScore, distanceScore, normalizedCurationScore,
 * recommendationTier, sunny, weatherReason. All of these remain on the
 * internal RankedCuratedCandidate and continue to drive ranking.
 */

import type {
  CuratedRecommendationResult,
  CuratedRecommendationState,
  CuratedRecommendationSummary,
} from "@/lib/recommend/getCuratedRecommendations";
import type { RankedCuratedCandidate } from "@/lib/recommend/rankCuratedCandidates";
import type { PlaceCategory } from "@/data/aucklandPlaces.v0_4";
import type {
  PublicFilterCategory,
  RadiusOptionKm,
} from "@/lib/curatedCandidates";

/** Slim, client-oriented weather record. Fields correspond 1:1 to NormalizedWeather. */
export interface RecommendationWeatherDTO {
  provider: string;
  observedAt: string;
  condition: string;
  temperatureC?: number;
  cloudPct?: number;
  precipMm?: number;
}

/** Public candidate DTO. */
export interface RecommendationPlaceDTO {
  id: string;
  name: string;
  suburb: string;
  category: PlaceCategory;
  categories: PlaceCategory[];

  distanceKm: number;

  shortDescription?: string;
  bestFor: string[];
  vibe: string[];
  bestTime: string[];

  googleMapsUrl: string;

  weatherStatus: "available" | "unavailable";
  weather: RecommendationWeatherDTO | null;

  sunScore?: number;
}

export interface CuratedRecommendationResponseData {
  state: CuratedRecommendationState;
  query: {
    radiusKm: RadiusOptionKm;
    category: PublicFilterCategory;
  };
  summary: CuratedRecommendationSummary;
  suggestedRadiusKm?: RadiusOptionKm;

  primary: RecommendationPlaceDTO[];
  fallback: RecommendationPlaceDTO[];
  unavailable: RecommendationPlaceDTO[];
}

// -----------------------------------------------------------------------------
// Mapping
// -----------------------------------------------------------------------------

function toWeatherDTO(
  candidate: RankedCuratedCandidate
): RecommendationWeatherDTO | null {
  const w = candidate.weather;
  if (w == null) return null;
  return {
    provider: w.provider,
    observedAt: w.observedAt,
    condition: w.condition,
    ...(w.temperatureC !== undefined && { temperatureC: w.temperatureC }),
    ...(w.cloudPct !== undefined && { cloudPct: w.cloudPct }),
    ...(w.precipMm !== undefined && { precipMm: w.precipMm }),
  };
}

export function toRecommendationPlaceDTO(
  candidate: RankedCuratedCandidate
): RecommendationPlaceDTO {
  return {
    id: candidate.id,
    name: candidate.name,
    suburb: candidate.suburb,
    category: candidate.category,
    categories: candidate.categories,

    distanceKm: candidate.distanceKm,

    ...(candidate.shortDescription !== undefined && {
      shortDescription: candidate.shortDescription,
    }),
    bestFor: candidate.bestFor,
    vibe: candidate.vibe,
    bestTime: candidate.bestTime,

    googleMapsUrl: candidate.googleMapsUrl,

    weatherStatus: candidate.weatherStatus,
    weather: toWeatherDTO(candidate),

    ...(candidate.sunScore !== undefined && { sunScore: candidate.sunScore }),
  };
}

export function toCuratedRecommendationResponse(
  result: CuratedRecommendationResult
): CuratedRecommendationResponseData {
  return {
    state: result.state,
    query: result.query,
    summary: result.summary,
    ...(result.suggestedRadiusKm !== undefined && {
      suggestedRadiusKm: result.suggestedRadiusKm,
    }),
    primary: result.ranking.primary.map(toRecommendationPlaceDTO),
    fallback: result.ranking.fallback.map(toRecommendationPlaceDTO),
    unavailable: result.ranking.unavailable.map(toRecommendationPlaceDTO),
  };
}
