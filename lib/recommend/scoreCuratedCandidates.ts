/**
 * Phase 3 — Scored candidate layer.
 *
 * WeatherEnrichedCandidate[] -> CuratedScoredCandidate[]
 *
 * Attaches:
 *   - sunnyEvaluation      (boolean sunny classification, from evaluateSunny)
 *   - sunScore             (existing 0-100 weather suitability score, from computeSunScore)
 *   - distanceScore        (0-100, linear falloff over the selected radius)
 *   - normalizedCurationScore (2..5 source scale normalized to 0-100)
 *
 * Explicit non-goals for this phase (must NOT be introduced here):
 *   - finalScore / composite weighting
 *   - priority weighting (priority is preserved as editorial metadata only)
 *   - mood / bestFor / category weighting
 *   - Top-N selection
 *   - Any UI concerns
 *
 * Reuses existing project logic:
 *   - `evaluateSunny` from lib/weather (pure, consumes NormalizedWeather | null)
 *   - `computeSunScore` from src/lib/uiWeather (existing UI 0-100 formula;
 *      pure function, no client-only dependencies, safe to call server-side)
 */

import type { WeatherEnrichedCandidate } from "@/lib/recommend/enrichCuratedWeather";
import { evaluateSunny } from "@/lib/weather";
import type { SunnyEvaluation } from "@/lib/weather/sunny";
import { computeSunScore, type UIWeather } from "@/src/lib/uiWeather";

// -----------------------------------------------------------------------------
// Curation-score normalization
// -----------------------------------------------------------------------------

/**
 * The observed source scale for `curationScore` in the v0.4 dataset.
 * Distribution across the 35 eligible places: {2: 8, 3: 2, 4: 17, 5: 8}.
 * Values outside this range are clamped before normalization.
 */
export const CURATION_SCORE_SOURCE_MIN = 2;
export const CURATION_SCORE_SOURCE_MAX = 5;

/**
 * Linearly map a raw `curationScore` to a 0-100 scale.
 *
 *   normalizedCurationScore = ((clamped - min) / (max - min)) * 100
 *
 * Returns null when the input is not a finite number so callers can distinguish
 * "no curation signal" from "low curation score".
 */
export function normalizeCurationScore(
  raw: number | undefined | null,
  opts?: { min?: number; max?: number }
): number | null {
  if (raw == null || !Number.isFinite(raw)) return null;
  const min = opts?.min ?? CURATION_SCORE_SOURCE_MIN;
  const max = opts?.max ?? CURATION_SCORE_SOURCE_MAX;
  if (max <= min) return null;
  const clamped = Math.max(min, Math.min(max, raw));
  return Math.round(((clamped - min) / (max - min)) * 100);
}

// -----------------------------------------------------------------------------
// Distance score
// -----------------------------------------------------------------------------

/**
 * Distance score: linear falloff from 100 (at the origin) to 0 (at radius).
 *
 *   distanceScore = clamp(1 - distanceKm / selectedRadiusKm, 0, 1) * 100
 *
 *   0 km          -> 100
 *   half radius   -> 50
 *   radius        -> 0
 *   beyond radius -> 0 (clamped)
 *
 * The selected radius is REQUIRED; there is no hidden Auckland-wide constant.
 * Returns null when inputs are not usable so callers do not receive a
 * silently fabricated neutral value.
 */
export function computeDistanceScore(
  distanceKm: number,
  selectedRadiusKm: number
): number | null {
  if (
    !Number.isFinite(distanceKm) ||
    !Number.isFinite(selectedRadiusKm) ||
    selectedRadiusKm <= 0 ||
    distanceKm < 0
  ) {
    return null;
  }
  const ratio = 1 - distanceKm / selectedRadiusKm;
  const clamped = Math.max(0, Math.min(1, ratio));
  return Math.round(clamped * 100);
}

// -----------------------------------------------------------------------------
// Sun score adapter
// -----------------------------------------------------------------------------

/**
 * Adapts a NormalizedWeather (or null) into the UIWeather shape expected by
 * the existing `computeSunScore`. Structural subset — no field is invented.
 */
function toUiWeather(
  weather: WeatherEnrichedCandidate["weather"]
): UIWeather {
  if (weather == null) return null;
  return {
    ...(weather.temperatureC !== undefined && {
      temperatureC: weather.temperatureC,
    }),
    ...(weather.condition !== undefined && { condition: weather.condition }),
    ...(weather.cloudPct !== undefined && { cloudPct: weather.cloudPct }),
    ...(weather.precipMm !== undefined && { precipMm: weather.precipMm }),
  };
}

// -----------------------------------------------------------------------------
// Public shape
// -----------------------------------------------------------------------------

export type ScoringStatus =
  | "scored"
  | "weather_unavailable"
  /**
   * Reserved for future callers that need to defer a scoring decision because
   * a product policy is missing (e.g. how to combine component scores).
   * Not set by this module today.
   */
  | "needs_scoring_policy";

/**
 * WeatherEnrichedCandidate + component scores. All previous fields are
 * preserved unchanged; only scoring fields are added.
 *
 * No composite `finalScore` is included by design — product weighting has
 * not been decided.
 */
export interface CuratedScoredCandidate extends WeatherEnrichedCandidate {
  sunnyEvaluation: SunnyEvaluation;

  /** Existing 0-100 weather suitability score (from src/lib/uiWeather.computeSunScore). */
  sunScore?: number;

  /** 0-100 linear falloff score over the selected radius. */
  distanceScore?: number;

  /** curationScore normalized from the source scale (2..5) to 0-100. */
  normalizedCurationScore?: number;

  scoringStatus: ScoringStatus;
}

export interface ScoreCandidatesOptions {
  /** Selected user-visible radius in kilometres (2 / 5 / 10 / 20). Required for distanceScore. */
  selectedRadiusKm: number;

  /**
   * Optional overrides for curationScore normalization. Defaults to the
   * observed v0.4 dataset scale (2..5).
   */
  curationScoreScale?: { min?: number; max?: number };
}

// -----------------------------------------------------------------------------
// Scoring
// -----------------------------------------------------------------------------

/**
 * Attach component scores to a single candidate.
 *
 * IMPORTANT invariants:
 *   - `weatherStatus === "unavailable"` -> `sunnyEvaluation.isSunny === null`
 *     and `sunScore` is left undefined (never a fabricated 50 or 100).
 *   - `distanceScore` is only present when a valid radius was provided.
 *   - `normalizedCurationScore` uses the observed source scale.
 *   - No combined/final score is computed; ranking policy is deferred.
 */
export function scoreCandidate(
  candidate: WeatherEnrichedCandidate,
  options: ScoreCandidatesOptions
): CuratedScoredCandidate {
  const sunnyEvaluation = evaluateSunny(candidate.weather);

  const distanceScore = computeDistanceScore(
    candidate.distanceKm,
    options.selectedRadiusKm
  );

  const normalizedCurationScore = normalizeCurationScore(
    candidate.curationScore,
    options.curationScoreScale
  );

  const weatherUnavailable = candidate.weatherStatus === "unavailable";
  const sunScoreResult = weatherUnavailable
    ? { score: null as number | null }
    : computeSunScore(toUiWeather(candidate.weather));

  const sunScore =
    typeof sunScoreResult.score === "number" ? sunScoreResult.score : undefined;

  const scoringStatus: ScoringStatus = weatherUnavailable
    ? "weather_unavailable"
    : "scored";

  return {
    ...candidate,
    sunnyEvaluation,
    ...(sunScore !== undefined && { sunScore }),
    ...(distanceScore !== null && { distanceScore }),
    ...(normalizedCurationScore !== null && { normalizedCurationScore }),
    scoringStatus,
  };
}

/**
 * Batch-score candidates. Pure function; order preserved; no sorting.
 * Ranking / Top-N selection is intentionally left to a later phase.
 */
export function scoreCuratedCandidates(
  candidates: WeatherEnrichedCandidate[],
  options: ScoreCandidatesOptions
): CuratedScoredCandidate[] {
  if (!Array.isArray(candidates) || candidates.length === 0) return [];
  return candidates.map((c) => scoreCandidate(c, options));
}
