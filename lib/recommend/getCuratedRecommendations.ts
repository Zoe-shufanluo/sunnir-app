/**
 * Phase 5 — Curated recommendation orchestration.
 *
 * Composes the previously-built modules in exactly the required order:
 *
 *   getCuratedCandidates(lat, lng, { radiusKm, category })  // Phase 1
 *     -> enrichCandidatesWithWeather(...)                   // Phase 2
 *        -> scoreCuratedCandidates(..., { selectedRadiusKm })  // Phase 3
 *           -> rankCuratedCandidates(...)                    // Phase 4
 *
 * Also classifies the response into one of four truthful states and computes
 * an optional wider-radius suggestion when no curated candidates were found.
 *
 * This module reuses existing infrastructure:
 *   - Weather provider from lib/weather (`getWeatherProvider`)
 *   - Sunny criteria stay the shared `getSunnyCriteriaFromEnv()` — no
 *     curated-specific thresholds
 *
 * No new response-level cache is added; the weather layer already provides
 * TTL + in-flight dedupe per candidate coordinate.
 */

import {
  getCuratedCandidates,
  RADIUS_OPTIONS_KM,
  type CuratedCandidate,
  type PublicFilterCategory,
  type RadiusOptionKm,
} from "@/lib/curatedCandidates";
import { enrichCandidatesWithWeatherResult } from "@/lib/recommend/enrichCuratedWeather";
import {
  rankCuratedCandidates,
  type CuratedRankingResult,
} from "@/lib/recommend/rankCuratedCandidates";
import { scoreCuratedCandidates } from "@/lib/recommend/scoreCuratedCandidates";
import { getWeatherProvider } from "@/lib/weather";
import type { WeatherProvider } from "@/lib/weather/types";

export type CuratedRecommendationState =
  | "sunny_results"
  | "no_sunny_results"
  | "weather_unavailable"
  | "no_candidates";

export interface CuratedRecommendationSummary {
  candidateCount: number;
  primaryCount: number;
  fallbackCount: number;
  unavailableCount: number;
}

export interface CuratedRecommendationResult {
  state: CuratedRecommendationState;
  query: {
    radiusKm: RadiusOptionKm;
    category: PublicFilterCategory;
  };
  summary: CuratedRecommendationSummary;
  /**
   * Only present when state === "no_candidates" and a wider supported radius
   * exists (2->5, 5->10, 10->20). Never populated for other states.
   * The user's original radius is preserved in `query.radiusKm` — this is a
   * suggestion for the UI, not an automatic widening.
   */
  suggestedRadiusKm?: RadiusOptionKm;
  ranking: CuratedRankingResult;
  /** Provider name that produced the weather signals (mock | openweather | stub | ...). */
  provider: string;
  /** Diagnostics from the weather layer — for logging/observability. */
  meta: {
    weatherRequested: number;
    weatherAvailable: number;
    weatherUnavailable: number;
    weatherCacheHits: number;
    weatherTookMs: number;
    /** True when the provider returned zero successful results — hint of a provider-wide failure. */
    looksLikeProviderFailure: boolean;
    tookMs: number;
  };
}

export interface GetCuratedRecommendationsInput {
  lat: number;
  lng: number;
  radiusKm: RadiusOptionKm;
  category: PublicFilterCategory;
}

export interface GetCuratedRecommendationsOptions {
  /** Injectable weather provider; primarily for validation/tests. */
  provider?: WeatherProvider;
  /** Optional overrides passed through to the enrichment layer. */
  enrich?: {
    timeoutMs?: number;
    concurrency?: number;
    useCache?: boolean;
    cacheTtlMs?: number;
  };
}

// Ordered list so the wider-radius suggestion is a simple index lookup.
const ORDERED_RADII: RadiusOptionKm[] = [...RADIUS_OPTIONS_KM];

function nextWiderRadius(current: RadiusOptionKm): RadiusOptionKm | undefined {
  const i = ORDERED_RADII.indexOf(current);
  if (i === -1) return undefined;
  return ORDERED_RADII[i + 1];
}

/**
 * Fetch curated recommendations for a user location.
 *
 * Ordering guarantee: candidate filtering ALWAYS runs before any weather
 * lookup, so we never fetch weather for the full 35-place set.
 *
 * Provider config errors (e.g. missing OPENWEATHER_API_KEY in production) are
 * intentionally propagated as exceptions rather than being folded into the
 * `weather_unavailable` state — the caller (route) can translate them into a
 * clear structured server error.
 */
export async function getCuratedRecommendations(
  input: GetCuratedRecommendationsInput,
  options: GetCuratedRecommendationsOptions = {}
): Promise<CuratedRecommendationResult> {
  const started = Date.now();

  // Resolve provider up front so a config error surfaces before any work.
  const provider = options.provider ?? getWeatherProvider();

  // Phase 1 — filter first, always.
  const candidates: CuratedCandidate[] = getCuratedCandidates(
    input.lat,
    input.lng,
    { radiusKm: input.radiusKm, category: input.category }
  );

  if (candidates.length === 0) {
    const suggestedRadiusKm = nextWiderRadius(input.radiusKm);
    return {
      state: "no_candidates",
      query: { radiusKm: input.radiusKm, category: input.category },
      summary: {
        candidateCount: 0,
        primaryCount: 0,
        fallbackCount: 0,
        unavailableCount: 0,
      },
      ...(suggestedRadiusKm !== undefined && { suggestedRadiusKm }),
      ranking: { primary: [], fallback: [], unavailable: [] },
      provider: provider.name,
      meta: {
        weatherRequested: 0,
        weatherAvailable: 0,
        weatherUnavailable: 0,
        weatherCacheHits: 0,
        weatherTookMs: 0,
        looksLikeProviderFailure: false,
        tookMs: Date.now() - started,
      },
    };
  }

  // Phase 2 — enrich the filtered candidates only (weather at PLACE coords).
  const {
    candidates: enriched,
    stats: weatherStats,
  } = await enrichCandidatesWithWeatherResult(candidates, {
    provider,
    ...(options.enrich?.timeoutMs !== undefined && {
      timeoutMs: options.enrich.timeoutMs,
    }),
    ...(options.enrich?.concurrency !== undefined && {
      concurrency: options.enrich.concurrency,
    }),
    ...(options.enrich?.useCache !== undefined && {
      useCache: options.enrich.useCache,
    }),
    ...(options.enrich?.cacheTtlMs !== undefined && {
      cacheTtlMs: options.enrich.cacheTtlMs,
    }),
  });

  // Phase 3 — score components (no combined score).
  const scored = scoreCuratedCandidates(enriched, {
    selectedRadiusKm: input.radiusKm,
  });

  // Phase 4 — rank into tiers.
  const ranking = rankCuratedCandidates(scored);

  const primaryCount = ranking.primary.length;
  const fallbackCount = ranking.fallback.length;
  const unavailableCount = ranking.unavailable.length;

  let state: CuratedRecommendationState;
  if (primaryCount > 0) state = "sunny_results";
  else if (fallbackCount > 0) state = "no_sunny_results";
  else if (unavailableCount > 0) state = "weather_unavailable";
  else state = "no_candidates";

  return {
    state,
    query: { radiusKm: input.radiusKm, category: input.category },
    summary: {
      candidateCount: candidates.length,
      primaryCount,
      fallbackCount,
      unavailableCount,
    },
    // No suggestedRadiusKm here — suggestion is only for empty candidate lists.
    ranking,
    provider: provider.name,
    meta: {
      weatherRequested: weatherStats.requested,
      weatherAvailable: weatherStats.available,
      weatherUnavailable: weatherStats.unavailable,
      weatherCacheHits: weatherStats.cacheHits,
      weatherTookMs: weatherStats.tookMs,
      looksLikeProviderFailure: weatherStats.looksLikeProviderFailure,
      tookMs: Date.now() - started,
    },
  };
}
