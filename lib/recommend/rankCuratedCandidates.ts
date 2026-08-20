/**
 * Phase 4 — Ranking layer for curated candidates.
 *
 * CuratedScoredCandidate[] -> CuratedRankingResult
 *
 * Assigns each candidate to one of three truthful tiers and, for the two
 * scoreable tiers, computes a finalScore from the three component scores.
 *
 * Tiers (see PRD):
 *   - primary     : weather available AND isSunny === true  AND sunScore present
 *   - fallback    : weather available AND isSunny === false AND sunScore present
 *   - unavailable : weather unavailable OR isSunny === null OR sunScore missing
 *
 * Explicit non-goals (must NOT appear here):
 *   - Top-N padding (primary is never filled with fallback candidates)
 *   - priority weighting                  (priority stays as editorial metadata)
 *   - category weighting                  (category is a hard filter in Phase 1 already)
 *   - bestFor / vibe / bestTime weighting (reserved for future personalization)
 *   - API/UI integration                  (this module is standalone)
 */

import type { CuratedScoredCandidate } from "@/lib/recommend/scoreCuratedCandidates";

// -----------------------------------------------------------------------------
// Weights (explicit, sum to 1)
// -----------------------------------------------------------------------------

export const SUN_SCORE_WEIGHT = 0.55;
export const DISTANCE_SCORE_WEIGHT = 0.3;
export const CURATION_SCORE_WEIGHT = 0.15;

const WEIGHT_SUM =
  SUN_SCORE_WEIGHT + DISTANCE_SCORE_WEIGHT + CURATION_SCORE_WEIGHT;

// Assertion runs at module load time so a bad edit fails fast.
if (Math.abs(WEIGHT_SUM - 1) > 1e-9) {
  throw new Error(
    `[rankCuratedCandidates] Ranking weights must sum to 1, got ${WEIGHT_SUM}`
  );
}

// -----------------------------------------------------------------------------
// Public shape
// -----------------------------------------------------------------------------

export type RecommendationTier = "primary" | "fallback" | "unavailable";

export interface RankedCuratedCandidate extends CuratedScoredCandidate {
  recommendationTier: RecommendationTier;
  /**
   * 0-100 composite score. Present only for "primary" and "fallback" candidates
   * AND only when every required component (sunScore, distanceScore,
   * normalizedCurationScore) is present. Never fabricated.
   */
  finalScore?: number;
}

export interface CuratedRankingResult {
  primary: RankedCuratedCandidate[];
  fallback: RankedCuratedCandidate[];
  unavailable: RankedCuratedCandidate[];
}

// -----------------------------------------------------------------------------
// Final score
// -----------------------------------------------------------------------------

/**
 *   finalScore =
 *     sunScore                  * SUN_SCORE_WEIGHT       (0.55)
 *     + distanceScore           * DISTANCE_SCORE_WEIGHT  (0.30)
 *     + normalizedCurationScore * CURATION_SCORE_WEIGHT  (0.15)
 *
 * All component scores are already normalized to 0..100, so finalScore is in
 * 0..100. Result is rounded to the nearest integer to match `sunScore`'s
 * integer style (used by the existing UI card).
 *
 * Returns null when any required component score is missing — we do not
 * fabricate a neutral value in that case.
 */
export function computeFinalScore(components: {
  sunScore: number | undefined;
  distanceScore: number | undefined;
  normalizedCurationScore: number | undefined;
}): number | null {
  const { sunScore, distanceScore, normalizedCurationScore } = components;
  if (
    typeof sunScore !== "number" ||
    typeof distanceScore !== "number" ||
    typeof normalizedCurationScore !== "number" ||
    !Number.isFinite(sunScore) ||
    !Number.isFinite(distanceScore) ||
    !Number.isFinite(normalizedCurationScore)
  ) {
    return null;
  }
  const raw =
    sunScore * SUN_SCORE_WEIGHT +
    distanceScore * DISTANCE_SCORE_WEIGHT +
    normalizedCurationScore * CURATION_SCORE_WEIGHT;
  return Math.round(raw);
}

// -----------------------------------------------------------------------------
// Tier assignment
// -----------------------------------------------------------------------------

function assignTier(c: CuratedScoredCandidate): RecommendationTier {
  const weatherAvailable = c.weatherStatus === "available";
  const sunScorePresent = typeof c.sunScore === "number";
  const isSunny = c.sunnyEvaluation?.isSunny;

  if (!weatherAvailable || sunScorePresent === false || isSunny === null || isSunny === undefined) {
    return "unavailable";
  }
  return isSunny ? "primary" : "fallback";
}

// -----------------------------------------------------------------------------
// Sorting
// -----------------------------------------------------------------------------

// For "descending" comparisons, treat missing numbers as -Infinity so they
// sink to the bottom rather than corrupting the order via NaN comparisons.
function descNum(a: number | undefined, b: number | undefined): number {
  const av = typeof a === "number" && Number.isFinite(a) ? a : -Infinity;
  const bv = typeof b === "number" && Number.isFinite(b) ? b : -Infinity;
  return bv - av;
}

function ascNum(a: number | undefined, b: number | undefined): number {
  const av = typeof a === "number" && Number.isFinite(a) ? a : Infinity;
  const bv = typeof b === "number" && Number.isFinite(b) ? b : Infinity;
  return av - bv;
}

/**
 * Sort primary/fallback:
 *   1. finalScore desc
 *   2. sunScore desc
 *   3. distanceKm asc
 *   4. normalizedCurationScore desc
 *   5. id asc  (final deterministic tie-breaker)
 */
function compareScored(a: RankedCuratedCandidate, b: RankedCuratedCandidate): number {
  const d1 = descNum(a.finalScore, b.finalScore);
  if (d1 !== 0) return d1;
  const d2 = descNum(a.sunScore, b.sunScore);
  if (d2 !== 0) return d2;
  const d3 = ascNum(a.distanceKm, b.distanceKm);
  if (d3 !== 0) return d3;
  const d4 = descNum(a.normalizedCurationScore, b.normalizedCurationScore);
  if (d4 !== 0) return d4;
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

/**
 * Sort unavailable (diagnostic order):
 *   1. distanceKm asc
 *   2. id asc
 */
function compareUnavailable(
  a: RankedCuratedCandidate,
  b: RankedCuratedCandidate
): number {
  const d1 = ascNum(a.distanceKm, b.distanceKm);
  if (d1 !== 0) return d1;
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

// -----------------------------------------------------------------------------
// Main
// -----------------------------------------------------------------------------

/**
 * Partition scored candidates into { primary, fallback, unavailable } and
 * apply the tier-specific deterministic ordering.
 *
 * Order preservation guarantee: this function never moves a candidate from
 * one tier to another to pad Top-N. If there are only 2 primary results, the
 * primary array has 2 entries. Callers are responsible for any UI decisions
 * about combining or truncating.
 */
export function rankCuratedCandidates(
  candidates: CuratedScoredCandidate[]
): CuratedRankingResult {
  const result: CuratedRankingResult = {
    primary: [],
    fallback: [],
    unavailable: [],
  };
  if (!Array.isArray(candidates) || candidates.length === 0) return result;

  for (const c of candidates) {
    const tier = assignTier(c);
    if (tier === "unavailable") {
      result.unavailable.push({
        ...c,
        recommendationTier: "unavailable",
        // finalScore intentionally omitted — no fabrication.
      });
      continue;
    }
    const finalScore = computeFinalScore({
      sunScore: c.sunScore,
      distanceScore: c.distanceScore,
      normalizedCurationScore: c.normalizedCurationScore,
    });
    result[tier].push({
      ...c,
      recommendationTier: tier,
      ...(finalScore !== null && { finalScore }),
    });
  }

  result.primary.sort(compareScored);
  result.fallback.sort(compareScored);
  result.unavailable.sort(compareUnavailable);

  return result;
}
