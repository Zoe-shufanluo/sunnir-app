/**
 * MVP candidate point generator: concentric rings + bearing sampling.
 * Only produces coordinates; no distance computation, sorting, or filtering.
 */

import { destinationPoint } from './geo'
import type { CandidatePoint } from './recommend/types'

export type Origin = { lat: number; lon: number }

const BEARINGS_DEG = [0, 60, 120, 180, 240, 300]

/**
 * Choose ring radii in km so we have near / mid / far tiers.
 * When maxDistanceKm is small (e.g. 1–5), scale down proportionally.
 */
function getRingRadiiKm(maxDistanceKm: number): number[] {
  if (maxDistanceKm <= 0) return [1]
  if (maxDistanceKm < 15) {
    return [
      Math.max(0.5, maxDistanceKm * 0.2),
      maxDistanceKm * 0.5,
      maxDistanceKm * 0.85,
    ]
  }
  return [
    10,
    Math.min(80, Math.max(30, maxDistanceKm * 0.2)),
    maxDistanceKm * 0.6,
    maxDistanceKm * 0.9,
  ]
}

/**
 * Generate candidate points around origin: multiple rings × bearings.
 * desiredCount is a hint; actual count = rings.length * bearings (may exceed).
 */
export function generateCandidatePoints(
  origin: Origin,
  maxDistanceKm: number,
  desiredCount: number
): CandidatePoint[] {
  const radii = getRingRadiiKm(maxDistanceKm)
  const points: CandidatePoint[] = []

  for (const radiusKm of radii) {
    const tier =
      radiusKm <= 12
        ? 'near'
        : radiusKm <= 80
          ? 'mid'
          : 'far'
    const reason = `${tier}-ring-${Math.round(radiusKm)}km`

    for (const bearingDeg of BEARINGS_DEG) {
      const { lat, lon } = destinationPoint(
        origin.lat,
        origin.lon,
        bearingDeg,
        radiusKm
      )
      points.push({ lat, lon, reason })
    }
  }

  return points
}
