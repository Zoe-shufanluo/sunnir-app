/**
 * Navigation URL builders (Google Maps + Amap). Pure functions, no IO.
 */

import { clampLat, normalizeLon } from '@/lib/geo'

const PRECISION = 6

export type TransportMode = 'drive' | 'transit' | 'walk' | 'bike'

export type BuildNavigationUrlsParams = {
  origin: { lat: number; lon: number }
  destination: { lat: number; lon: number }
  transportMode: TransportMode
  destinationName?: string
  locale?: string
}

export type NavigationUrlsResult = {
  google: string
  amap: string
  amapModeFallback?: boolean
}

function round6(n: number): number {
  return Math.round(n * 10 ** PRECISION) / 10 ** PRECISION
}

const GOOGLE_MODE: Record<TransportMode, string> = {
  drive: 'driving',
  transit: 'transit',
  walk: 'walking',
  bike: 'bicycling',
}

/** Amap mode: 0=驾车 1=公交 2=步行 3=骑行. bike (3) fallback to 2 (walk) for compatibility. */
const AMAP_MODE: Record<TransportMode, number> = {
  drive: 0,
  transit: 1,
  walk: 2,
  bike: 2,
}

export function buildNavigationUrls(params: BuildNavigationUrlsParams): NavigationUrlsResult {
  const {
    origin,
    destination,
    transportMode,
    destinationName = 'Sunny Spot',
  } = params

  const oLat = round6(clampLat(origin.lat))
  const oLon = round6(normalizeLon(origin.lon))
  const dLat = round6(clampLat(destination.lat))
  const dLon = round6(normalizeLon(destination.lon))

  const fromName = 'My Location'
  const toName = destinationName || 'Sunny Spot'

  const googleMode = GOOGLE_MODE[transportMode]
  const amapMode = AMAP_MODE[transportMode]
  const amapModeFallback = transportMode === 'bike'

  const originStr = `${oLat},${oLon}`
  const destStr = `${dLat},${dLon}`
  const googleUrl = new URL('https://www.google.com/maps/dir/')
  googleUrl.searchParams.set('api', '1')
  googleUrl.searchParams.set('origin', originStr)
  googleUrl.searchParams.set('destination', destStr)
  googleUrl.searchParams.set('travelmode', googleMode)

  const amapFrom = `${oLon},${oLat},${encodeURIComponent(fromName)}`
  const amapTo = `${dLon},${dLat},${encodeURIComponent(toName)}`
  const amapUrl = new URL('https://uri.amap.com/navigation')
  amapUrl.searchParams.set('from', amapFrom)
  amapUrl.searchParams.set('to', amapTo)
  amapUrl.searchParams.set('mode', String(amapMode))
  amapUrl.searchParams.set('policy', '0')
  amapUrl.searchParams.set('src', 'SunNIr')

  return {
    google: googleUrl.toString(),
    amap: amapUrl.toString(),
    ...(amapModeFallback && { amapModeFallback: true }),
  }
}
