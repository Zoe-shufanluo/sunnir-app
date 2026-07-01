/**
 * Shared types for recommend pipeline: candidates, scoring, ranking.
 * T4+ can extend ScoredCandidate with weather etc.
 */

export type LatLon = { lat: number; lon: number }

export type CandidatePoint = {
  lat: number
  lon: number
  name?: string
  reason?: string
}

export type ScoredCandidate = CandidatePoint & { distanceKm: number }

export type RankCandidatesStats = {
  inputCount: number
  dedupedCount: number
  inRangeCount: number
  outputCount: number
}

export type RecommendationStatus =
  | 'FOUND_SUNNY'
  | 'NO_SUNNY_IN_RADIUS'
  | 'NO_WEATHER_DATA'
  | 'ERROR_PARTIAL'

export type CandidateWithWeather = {
  lat: number
  lon: number
  distanceKm: number
  reason: string
  weather: unknown
  isSunny: boolean | null
  sunnyReason: string
  navigationUrls?: { google: string; amap: string }
}
