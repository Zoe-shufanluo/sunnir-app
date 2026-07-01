/**
 * Build recommendation (best + alternatives) from evaluated candidates. Attaches navigation URLs.
 */

import { buildNavigationUrls } from '@/lib/navigation/urls'
import type {
  CandidateWithWeather,
  LatLon,
  RecommendationStatus,
} from './types'

export type BuildRecommendationOpts = {
  sunnyOnly: boolean
  sunnyLimit: number
  origin: LatLon
  transportMode: 'drive' | 'transit' | 'walk' | 'bike'
}

export type RecommendationOutput = {
  status: RecommendationStatus
  best: CandidateWithWeather | null
  alternatives: CandidateWithWeather[]
  amapModeFallback?: boolean
}

function attachNavigation(
  origin: LatLon,
  transportMode: 'drive' | 'transit' | 'walk' | 'bike',
  items: CandidateWithWeather[]
): { items: CandidateWithWeather[]; amapModeFallback: boolean } {
  let amapModeFallback = false
  const itemsWithNav = items.map((c) => {
    const result = buildNavigationUrls({
      origin,
      destination: { lat: c.lat, lon: c.lon },
      transportMode,
      destinationName: (c as { name?: string }).name ?? 'Sunny Spot',
    })
    if (result.amapModeFallback) amapModeFallback = true
    return { ...c, navigationUrls: { google: result.google, amap: result.amap } }
  })
  return { items: itemsWithNav, amapModeFallback }
}

export function buildRecommendation(
  candidates: CandidateWithWeather[],
  opts: BuildRecommendationOpts
): RecommendationOutput {
  const { sunnyOnly, sunnyLimit, origin, transportMode } = opts
  const evaluated = candidates.filter((c) => c.weather != null).length
  const unknown = candidates.filter((c) => c.weather == null).length
  const sunnyList = candidates.filter((c) => c.isSunny === true)
  const sunnyCount = sunnyList.length

  if (evaluated === 0 && unknown > 0) {
    const nearest = candidates.slice(0, sunnyLimit).map((c) => ({
      ...c,
      sunnyReason: c.sunnyReason || 'no_weather',
    }))
    const { items, amapModeFallback } = attachNavigation(origin, transportMode, nearest)
    return {
      status: 'NO_WEATHER_DATA',
      best: null,
      alternatives: items,
      amapModeFallback,
    }
  }

  if (evaluated > 0 && sunnyCount === 0) {
    if (sunnyOnly) {
      return {
        status: 'NO_SUNNY_IN_RADIUS',
        best: null,
        alternatives: [],
      }
    }
    const slice = candidates.slice(0, sunnyLimit)
    const { items, amapModeFallback } = attachNavigation(origin, transportMode, slice)
    return {
      status: 'NO_SUNNY_IN_RADIUS',
      best: null,
      alternatives: items,
      amapModeFallback,
    }
  }

  const bestRaw = sunnyList[0] ?? null
  const restRaw = sunnyList.slice(1, sunnyLimit)
  let bestWithNav: CandidateWithWeather | null = null
  let amapModeFallback = false
  if (bestRaw) {
    const bestResult = attachNavigation(origin, transportMode, [bestRaw])
    bestWithNav = bestResult.items[0]!
    amapModeFallback = bestResult.amapModeFallback
  }
  const { items: restWithNav, amapModeFallback: restFallback } = attachNavigation(
    origin,
    transportMode,
    restRaw
  )
  return {
    status: 'FOUND_SUNNY',
    best: bestWithNav,
    alternatives: restWithNav,
    amapModeFallback: amapModeFallback || restFallback,
  }
}
