/**
 * T12: Cache key for POI results (cell-based, same approach as recommend).
 */

import { normalizeLon } from '@/lib/geo'

const CELL_DECIMALS = 2
const DEFAULT_RADIUS = 2500

function roundCell(v: number, decimals: number): number {
  const f = 10 ** decimals
  return Math.round(v * f) / f
}

export function buildPoiCacheKey(
  lat: number,
  lon: number,
  radiusMeters: number = DEFAULT_RADIUS
): string {
  const latCell = roundCell(lat, CELL_DECIMALS)
  const lonCell = roundCell(normalizeLon(lon), CELL_DECIMALS)
  return `poi:v1:lat=${latCell}:lon=${lonCell}:r=${radiusMeters}`
}
