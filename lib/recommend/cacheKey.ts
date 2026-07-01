/**
 * Stable cache key for recommend results: cell + params + provider + sunny criteria.
 */

import { normalizeLon } from '@/lib/geo'
import { getSunnyCriteriaFromEnv } from '@/lib/weather'

const CELL_DECIMALS = 2

export type CacheKeyParams = {
  lat: number
  lon: number
  maxDistanceKm: number
  sunnyOnly: boolean
  sunnyLimit: number
}

function roundCell(v: number, decimals: number): number {
  const f = 10 ** decimals
  return Math.round(v * f) / f
}

export function getCellForLog(params: { lat: number; lon: number }): { latCell: number; lonCell: number } {
  return {
    latCell: roundCell(params.lat, CELL_DECIMALS),
    lonCell: roundCell(normalizeLon(params.lon), CELL_DECIMALS),
  }
}

function criteriaString(): string {
  const c = getSunnyCriteriaFromEnv()
  const a = c.allowedConditions.join('|')
  return `c${c.cloudPctMax}_p${c.precipMmMax}_a${a}`
}

export function buildRecommendCacheKey(
  params: CacheKeyParams,
  providerName: string
): string {
  const latCell = roundCell(params.lat, CELL_DECIMALS)
  const lonCell = roundCell(normalizeLon(params.lon), CELL_DECIMALS)
  const so = params.sunnyOnly ? 1 : 0
  const crit = criteriaString()
  return `rec:v1:lat=${latCell}:lon=${lonCell}:r=${params.maxDistanceKm}:so=${so}:sl=${params.sunnyLimit}:prov=${providerName}:crit=${crit}`
}
